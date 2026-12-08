"""Packaged food barcode lookup (Open Food Facts + local cache), scoring, and comparison."""

import logging
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.models import PackagedProduct, ProductComparison, User
from app.repositories.user_repository import UserRepository
from app.utils.responses import AppError

logger = logging.getLogger(__name__)


def score_packaged_product(
    protein_100g: Optional[float],
    fiber_100g: Optional[float],
    sugar_100g: Optional[float],
    saturated_fat_100g: Optional[float],
    sodium_mg_100g: Optional[float],
) -> Tuple[int, List[str]]:
    """Compute transparent 0-100 packaged product score and nutritional warnings."""
    score = 60
    highlights: List[str] = []

    if protein_100g is not None:
        if protein_100g >= 15:
            score += 18
            highlights.append(f"High protein ({protein_100g:.1f}g/100g)")
        elif protein_100g >= 8:
            score += 8
            highlights.append(f"Good protein ({protein_100g:.1f}g/100g)")

    if fiber_100g is not None:
        if fiber_100g >= 6:
            score += 14
            highlights.append(f"High fiber ({fiber_100g:.1f}g/100g)")
        elif fiber_100g >= 3:
            score += 6

    if sugar_100g is not None:
        if sugar_100g > 15:
            score -= 22
            highlights.append(f"High sugar ({sugar_100g:.1f}g/100g)")
        elif sugar_100g <= 5:
            score += 6
            highlights.append("Low sugar")

    if saturated_fat_100g is not None:
        if saturated_fat_100g > 5:
            score -= 15
            highlights.append(f"High saturated fat ({saturated_fat_100g:.1f}g/100g)")
        elif saturated_fat_100g <= 1.5:
            score += 5

    if sodium_mg_100g is not None:
        if sodium_mg_100g > 500:
            score -= 18
            highlights.append(f"High sodium ({sodium_mg_100g:.0f}mg/100g)")
        elif sodium_mg_100g <= 120:
            score += 5
            highlights.append("Low sodium")

    if not highlights:
        highlights.append("Limited label nutrient fields available for scoring")

    return max(5, min(98, int(round(score)))), highlights


def serialize_product(p: PackagedProduct) -> Dict[str, Any]:
    return {
        "id": p.id,
        "barcode": p.barcode,
        "product_name": p.product_name,
        "brand": p.brand,
        "serving_size": p.serving_size,
        "ingredients_text": p.ingredients_text,
        "allergens": p.allergens_json or [],
        "per_serving": {
            "calories": p.calories_per_serving,
            "protein": p.protein_per_serving,
            "carbohydrates": p.carbs_per_serving,
            "fat": p.fat_per_serving,
            "saturated_fat": p.saturated_fat_per_serving,
            "sugar": p.sugar_per_serving,
            "fiber": p.fiber_per_serving,
            "sodium_mg": p.sodium_mg_per_serving,
        },
        "per_100g": {
            "calories": p.calories_100g,
            "protein": p.protein_100g,
            "carbohydrates": p.carbs_100g,
            "fat": p.fat_100g,
            "saturated_fat": p.saturated_fat_100g,
            "sugar": p.sugar_100g,
            "fiber": p.fiber_100g,
            "sodium_mg": p.sodium_mg_100g,
        },
        "nutrition_score": p.nutrition_score,
        "health_highlights": p.health_highlights_json or [],
        "price_inr": p.price_inr,
        "image_url": p.image_url if p.image_url and not p.image_url.endswith(".svg") else None,
        "source": p.source,
    }


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


class ProductService:
    """Barcode lookup via local DB + Open Food Facts, manual entry, and product comparison."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def lookup_barcode(self, db: Session, barcode: str) -> Dict[str, Any]:
        cleaned = "".join(ch for ch in barcode.strip() if ch.isalnum())
        if len(cleaned) < 4 or len(cleaned) > 32:
            raise AppError(
                message="Please enter a valid barcode (typically 8 to 14 digits).",
                status_code=status.HTTP_400_BAD_REQUEST,
                errors={"barcode": "Invalid barcode format"},
            )

        existing = (
            db.query(PackagedProduct).filter(PackagedProduct.barcode == cleaned).first()
        )
        if existing is not None:
            return {
                "found": True,
                "product": serialize_product(existing),
                "alternatives": self._find_alternatives(db, existing),
            }

        # Query Open Food Facts API v2 (world + India regional mirror fallback)
        candidate_urls = [
            f"{self.settings.OPEN_FOOD_FACTS_BASE_URL.rstrip('/')}/product/{cleaned}.json",
            f"https://in.openfoodfacts.org/api/v2/product/{cleaned}.json",
            f"https://world.openfoodfacts.org/api/v0/product/{cleaned}.json",
        ]
        try:
            with httpx.Client(timeout=8.0, follow_redirects=True) as client:
                for url in candidate_urls:
                    try:
                        resp = client.get(
                            url,
                            headers={"User-Agent": "ArogyaMitra/1.0 (fitness-app)"},
                        )
                        if resp.status_code == 200:
                            body = resp.json()
                            if body.get("status") == 1 and isinstance(body.get("product"), dict):
                                prod_raw = body["product"]
                                product = self._ingest_openfoodfacts_product(db, cleaned, prod_raw)
                                return {
                                    "found": True,
                                    "product": serialize_product(product),
                                    "alternatives": self._find_alternatives(db, product),
                                }
                    except Exception as inner_exc:
                        logger.debug("Open Food Facts mirror %s failed: %s", url, inner_exc)
        except Exception as exc:
            logger.warning("Open Food Facts lookup error for %s: %s", cleaned, exc)

        # Fallback: surface existing catalog products so user can search by name or add manually
        suggestions = self.search_products(db, query="")[:5]
        return {
            "found": False,
            "barcode": cleaned,
            "product": None,
            "alternatives": [],
            "search_suggestions": suggestions,
            "message": (
                f'Barcode "{cleaned}" was not found in Open Food Facts or local cache. '
                "Search by product name or add the product manually below."
            ),
        }

    def _ingest_openfoodfacts_product(
        self, db: Session, barcode: str, raw: Dict[str, Any]
    ) -> PackagedProduct:
        nutr = raw.get("nutriments") or {}
        name = (
            raw.get("product_name")
            or raw.get("product_name_en")
            or raw.get("generic_name")
            or f"Product {barcode}"
        )
        brands = raw.get("brands") or None
        serving_size = raw.get("serving_size") or None
        ingredients = raw.get("ingredients_text") or raw.get("ingredients_text_en") or None

        allergens_raw = raw.get("allergens_tags") or []
        allergens = [
            str(a).split(":")[-1].replace("-", " ").strip()
            for a in allergens_raw
            if a
        ]

        # Open Food Facts sodium_100g is in grams; convert to mg when present
        sodium_100g_g = _safe_float(nutr.get("sodium_100g"))
        sodium_srv_g = _safe_float(nutr.get("sodium_serving"))
        sodium_100g_mg = round(sodium_100g_g * 1000.0, 1) if sodium_100g_g is not None else None
        sodium_srv_mg = round(sodium_srv_g * 1000.0, 1) if sodium_srv_g is not None else None

        protein_100g = _safe_float(nutr.get("proteins_100g"))
        fiber_100g = _safe_float(nutr.get("fiber_100g"))
        sugar_100g = _safe_float(nutr.get("sugars_100g"))
        sat_fat_100g = _safe_float(nutr.get("saturated-fat_100g"))

        score, highlights = score_packaged_product(
            protein_100g=protein_100g,
            fiber_100g=fiber_100g,
            sugar_100g=sugar_100g,
            saturated_fat_100g=sat_fat_100g,
            sodium_mg_100g=sodium_100g_mg,
        )

        record = PackagedProduct(
            barcode=barcode,
            product_name=str(name)[:200],
            brand=str(brands)[:120] if brands else None,
            serving_size=str(serving_size)[:80] if serving_size else None,
            ingredients_text=str(ingredients) if ingredients else None,
            allergens_json=allergens,
            calories_per_serving=_safe_float(nutr.get("energy-kcal_serving")),
            protein_per_serving=_safe_float(nutr.get("proteins_serving")),
            carbs_per_serving=_safe_float(nutr.get("carbohydrates_serving")),
            fat_per_serving=_safe_float(nutr.get("fat_serving")),
            saturated_fat_per_serving=_safe_float(nutr.get("saturated-fat_serving")),
            sugar_per_serving=_safe_float(nutr.get("sugars_serving")),
            fiber_per_serving=_safe_float(nutr.get("fiber_serving")),
            sodium_mg_per_serving=sodium_srv_mg,
            calories_100g=_safe_float(nutr.get("energy-kcal_100g")),
            protein_100g=protein_100g,
            carbs_100g=_safe_float(nutr.get("carbohydrates_100g")),
            fat_100g=_safe_float(nutr.get("fat_100g")),
            saturated_fat_100g=sat_fat_100g,
            sugar_100g=sugar_100g,
            fiber_100g=fiber_100g,
            sodium_mg_100g=sodium_100g_mg,
            nutrition_score=score,
            health_highlights_json=highlights,
            price_inr=None,
            image_url=raw.get("image_front_small_url") or raw.get("image_front_url") or raw.get("image_url"),
            source="openfoodfacts",
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return record

    def _find_alternatives(
        self, db: Session, target: PackagedProduct, limit: int = 3
    ) -> List[Dict[str, Any]]:
        better = (
            db.query(PackagedProduct)
            .filter(
                PackagedProduct.id != target.id,
                PackagedProduct.nutrition_score > target.nutrition_score,
            )
            .order_by(PackagedProduct.nutrition_score.desc())
            .limit(limit)
            .all()
        )
        return [serialize_product(p) for p in better]

    def search_products(self, db: Session, query: str = "") -> List[Dict[str, Any]]:
        q = db.query(PackagedProduct)
        if query.strip():
            term = f"%{query.strip()}%"
            q = q.filter(
                or_(
                    PackagedProduct.product_name.ilike(term),
                    PackagedProduct.brand.ilike(term),
                    PackagedProduct.barcode.ilike(term),
                )
            )
        items = q.order_by(PackagedProduct.nutrition_score.desc()).limit(60).all()
        return [serialize_product(p) for p in items]

    def create_manual_product(
        self, db: Session, user: User, data: Dict[str, Any]
    ) -> Dict[str, Any]:
        barcode = "".join(ch for ch in str(data["barcode"]).strip() if ch.isalnum())
        if not barcode:
            raise AppError("Valid barcode is required.", status_code=status.HTTP_400_BAD_REQUEST)

        if db.query(PackagedProduct).filter(PackagedProduct.barcode == barcode).first():
            raise AppError(
                message="A product with this barcode already exists.",
                status_code=status.HTTP_409_CONFLICT,
                errors={"barcode": "Duplicate barcode"},
            )

        score, highlights = score_packaged_product(
            protein_100g=data.get("protein_100g"),
            fiber_100g=data.get("fiber_100g"),
            sugar_100g=data.get("sugar_100g"),
            saturated_fat_100g=data.get("saturated_fat_100g"),
            sodium_mg_100g=data.get("sodium_mg_100g"),
        )
        prod = PackagedProduct(
            barcode=barcode,
            product_name=data["product_name"].strip(),
            brand=data.get("brand"),
            serving_size=data.get("serving_size"),
            ingredients_text=data.get("ingredients_text"),
            allergens_json=data.get("allergens") or [],
            calories_per_serving=data.get("calories_per_serving"),
            protein_per_serving=data.get("protein_per_serving"),
            carbs_per_serving=data.get("carbs_per_serving"),
            fat_per_serving=data.get("fat_per_serving"),
            saturated_fat_per_serving=data.get("saturated_fat_per_serving"),
            sugar_per_serving=data.get("sugar_per_serving"),
            fiber_per_serving=data.get("fiber_per_serving"),
            sodium_mg_per_serving=data.get("sodium_mg_per_serving"),
            calories_100g=data.get("calories_100g"),
            protein_100g=data.get("protein_100g"),
            carbs_100g=data.get("carbs_100g"),
            fat_100g=data.get("fat_100g"),
            saturated_fat_100g=data.get("saturated_fat_100g"),
            sugar_100g=data.get("sugar_100g"),
            fiber_100g=data.get("fiber_100g"),
            sodium_mg_100g=data.get("sodium_mg_100g"),
            nutrition_score=score,
            health_highlights_json=highlights,
            price_inr=data.get("price_inr"),
            image_url=data.get("image_url") or "/images/foods/snack.svg",
            source="manual_entry",
            created_by_user_id=user.id,
        )
        db.add(prod)
        db.commit()
        db.refresh(prod)
        return serialize_product(prod)

    def compare_products(
        self,
        db: Session,
        user: User,
        product_ids: List[int],
    ) -> Dict[str, Any]:
        unique_ids = list(dict.fromkeys(product_ids))
        if len(unique_ids) < 2:
            raise AppError(
                message="Select at least 2 products to compare.",
                status_code=status.HTTP_400_BAD_REQUEST,
                errors={"product_ids": "Minimum 2 products required"},
            )

        products = (
            db.query(PackagedProduct).filter(PackagedProduct.id.in_(unique_ids)).all()
        )
        if len(products) < 2:
            raise AppError(
                message="One or more selected products were not found.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"product_ids": "Products missing"},
            )

        profile = UserRepository.get_or_create_profile(db, user.id)
        goal = (profile.fitness_goal or "general_fitness").lower()

        def rank_key(p: PackagedProduct) -> float:
            score = float(p.nutrition_score)
            if "muscle" in goal and p.protein_100g is not None:
                score += p.protein_100g * 0.5
            elif ("loss" in goal or "cut" in goal) and p.calories_100g is not None:
                score -= p.calories_100g * 0.03
            return score

        ranked = sorted(products, key=rank_key, reverse=True)
        winner = ranked[0]

        priced = [p for p in products if p.price_inr is not None]
        price_diff = None
        if len(priced) >= 2:
            prices = [p.price_inr for p in priced]
            price_diff = round(max(prices) - min(prices), 2)

        criteria = [
            f"Best overall match for {goal.replace('_', ' ')}: {winner.product_name} (Score {winner.nutrition_score}/100).",
            "Compared using transparent criteria: protein density, fiber, added sugar, saturated fat, and sodium per 100g.",
        ]
        if price_diff is not None:
            cheapest = min(priced, key=lambda p: p.price_inr)
            criteria.append(
                f"Verified price difference across priced items: ₹{price_diff} (lowest: {cheapest.product_name} at ₹{cheapest.price_inr})."
            )

        summary = {
            "winner_product_id": winner.id,
            "winner_product_name": winner.product_name,
            "criteria": criteria,
            "price_difference_inr": price_diff,
            "alternatives": self._find_alternatives(db, ranked[-1], limit=3),
        }

        comparison = ProductComparison(
            user_id=user.id,
            title=" vs ".join(p.product_name for p in products)[:200],
            product_ids_json=[p.id for p in products],
            comparison_summary_json=summary,
        )
        db.add(comparison)
        db.commit()
        db.refresh(comparison)

        return {
            "comparison_id": comparison.id,
            "products": [serialize_product(p) for p in products],
            "summary": summary,
            "created_at": comparison.created_at.isoformat(),
        }
