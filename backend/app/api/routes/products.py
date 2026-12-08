"""Packaged food barcode lookup, manual entry, and comparison routes."""

from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import ProductComparison, User
from app.services.product_service import ProductService
from app.utils.responses import success_response

router = APIRouter(prefix="/products", tags=["Packaged Products & Comparison"])


class ManualProductCreateRequest(BaseModel):
    barcode: str = Field(..., min_length=4, max_length=64)
    product_name: str = Field(..., min_length=2, max_length=200)
    brand: Optional[str] = Field(default=None, max_length=120)
    serving_size: Optional[str] = Field(default=None, max_length=80)
    ingredients_text: Optional[str] = Field(default=None, max_length=2000)
    allergens: List[str] = Field(default_factory=list)
    calories_per_serving: Optional[float] = Field(default=None, ge=0, le=5000)
    protein_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    carbs_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    fat_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    saturated_fat_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    sugar_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    fiber_per_serving: Optional[float] = Field(default=None, ge=0, le=500)
    sodium_mg_per_serving: Optional[float] = Field(default=None, ge=0, le=50000)
    calories_100g: Optional[float] = Field(default=None, ge=0, le=5000)
    protein_100g: Optional[float] = Field(default=None, ge=0, le=500)
    carbs_100g: Optional[float] = Field(default=None, ge=0, le=500)
    fat_100g: Optional[float] = Field(default=None, ge=0, le=500)
    saturated_fat_100g: Optional[float] = Field(default=None, ge=0, le=500)
    sugar_100g: Optional[float] = Field(default=None, ge=0, le=500)
    fiber_100g: Optional[float] = Field(default=None, ge=0, le=500)
    sodium_mg_100g: Optional[float] = Field(default=None, ge=0, le=50000)
    price_inr: Optional[float] = Field(default=None, ge=0, le=50000)
    image_url: Optional[str] = Field(default=None, max_length=500)


class ProductCompareRequest(BaseModel):
    product_ids: List[int] = Field(..., min_length=2, max_length=5)


@router.get("/barcode/{barcode}")
def lookup_barcode(
    barcode: str,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    service = ProductService()
    result = service.lookup_barcode(db, barcode)
    return success_response(
        message="Barcode lookup completed",
        data=result,
    )


@router.get("/search")
def search_products(
    q: str = Query(default="", max_length=120),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    service = ProductService()
    items = service.search_products(db, query=q)
    return success_response(
        message="Packaged products retrieved successfully",
        data=items,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def add_manual_product(
    payload: ManualProductCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    service = ProductService()
    created = service.create_manual_product(db, current_user, payload.model_dump())
    return success_response(
        message="Packaged product added successfully",
        data=created,
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/compare", status_code=status.HTTP_201_CREATED)
def compare_products(
    payload: ProductCompareRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    service = ProductService()
    comparison = service.compare_products(db, current_user, payload.product_ids)
    return success_response(
        message="Product comparison generated successfully",
        data=comparison,
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/comparisons")
def list_comparisons(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(ProductComparison)
        .filter(ProductComparison.user_id == current_user.id)
        .order_by(ProductComparison.created_at.desc())
        .limit(20)
        .all()
    )
    return success_response(
        message="Comparison history retrieved successfully",
        data=[
            {
                "id": r.id,
                "title": r.title,
                "product_ids": r.product_ids_json,
                "summary": r.comparison_summary_json,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    )
