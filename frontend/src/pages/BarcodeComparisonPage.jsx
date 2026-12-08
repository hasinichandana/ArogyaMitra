import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CameraOff,
  CheckCircle2,
  Plus,
  Scale,
  Search,
} from 'lucide-react';
import { productService } from '../services/productService';
import { formatCurrencyINR } from '../utils/formatters';
import { getFoodImageUrl } from '../utils/imageMapper';
import SmartImage from '../components/common/SmartImage';
import {
  Alert,
  Badge,
  Button,
  Card,
  Modal,
  Spinner,
} from '../components/common/UI';

function NutritionValueCell({ value, unit = '' }) {
  if (value === null || value === undefined) {
    return <span className="text-slate-400">N/A</span>;
  }
  return (
    <span className="font-semibold text-slate-900">
      {value}
      {unit}
    </span>
  );
}

export default function BarcodeComparisonPage() {
  const videoRef = useRef(null);
  const controlsRef = useRef(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [scannedResult, setScannedResult] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState(null);

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [manualForm, setManualForm] = useState({
    barcode: '',
    product_name: '',
    brand: '',
    serving_size: '30g',
    ingredients_text: '',
    calories_100g: '',
    protein_100g: '',
    carbs_100g: '',
    fat_100g: '',
    saturated_fat_100g: '',
    sugar_100g: '',
    fiber_100g: '',
    sodium_mg_100g: '',
    price_inr: '',
    image_url: '',
  });

  const loadProducts = useCallback(async (q = '') => {
    setLoadingList(true);
    try {
      const res = await productService.searchProducts(q);
      setProducts(res.data || []);
    } catch (err) {
      setError(err?.message || 'Failed to load packaged products.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadProducts('');
    return () => {
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
    };
  }, [loadProducts]);

  const stopBarcodeCamera = () => {
    if (controlsRef.current) {
      controlsRef.current.stop();
      controlsRef.current = null;
    }
    setCameraActive(false);
  };

  const handleLookup = async (code) => {
    const clean = (code || barcodeInput).trim();
    if (!clean) {
      setError('Enter or scan a product barcode.');
      return;
    }
    setLookingUp(true);
    setError('');
    setSuccess('');
    try {
      const res = await productService.lookupBarcode(clean);
      setScannedResult(res.data);
      if (!res.data.found) {
        setManualForm((prev) => ({ ...prev, barcode: clean }));
      } else {
        await loadProducts(searchQuery);
      }
    } catch (err) {
      setError(err?.message || 'Barcode lookup failed.');
    } finally {
      setLookingUp(false);
    }
  };

  const startBarcodeCamera = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera barcode scanning is unavailable. Use manual barcode entry.');
      return;
    }
    try {
      const reader = new BrowserMultiFormatReader();
      setCameraActive(true);
      setTimeout(async () => {
        if (!videoRef.current) return;
        try {
          const controls = await reader.decodeFromVideoDevice(
            undefined,
            videoRef.current,
            (result) => {
              if (result) {
                const code = result.getText();
                setBarcodeInput(code);
                stopBarcodeCamera();
                handleLookup(code);
              }
            }
          );
          controlsRef.current = controls;
        } catch (err) {
          stopBarcodeCamera();
          setError(err?.message || 'Could not start camera barcode reader.');
        }
      }, 60);
    } catch {
      stopBarcodeCamera();
      setError('Camera permission denied. Enter barcode manually.');
    }
  };

  const toggleSelectCompare = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length >= 4
          ? [...prev.slice(1), id]
          : [...prev, id]
    );
  };

  const handleRunComparison = async () => {
    if (selectedIds.length < 2) {
      setError('Select at least 2 packaged products to compare.');
      return;
    }
    setComparing(true);
    setError('');
    try {
      const res = await productService.compareProducts(selectedIds);
      setComparison(res.data);
    } catch (err) {
      setError(err?.message || 'Comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setSavingManual(true);
    setError('');
    try {
      const toNum = (v) => (v === '' ? null : Number(v));
      const payload = {
        barcode: manualForm.barcode.trim(),
        product_name: manualForm.product_name.trim(),
        brand: manualForm.brand.trim() || null,
        serving_size: manualForm.serving_size.trim() || null,
        ingredients_text: manualForm.ingredients_text.trim() || null,
        calories_100g: toNum(manualForm.calories_100g),
        protein_100g: toNum(manualForm.protein_100g),
        carbs_100g: toNum(manualForm.carbs_100g),
        fat_100g: toNum(manualForm.fat_100g),
        saturated_fat_100g: toNum(manualForm.saturated_fat_100g),
        sugar_100g: toNum(manualForm.sugar_100g),
        fiber_100g: toNum(manualForm.fiber_100g),
        sodium_mg_100g: toNum(manualForm.sodium_mg_100g),
        price_inr: toNum(manualForm.price_inr),
        image_url: manualForm.image_url.trim() || null,
      };
      const res = await productService.createManualProduct(payload);
      setManualModalOpen(false);
      setScannedResult({ found: true, product: res.data, alternatives: [] });
      setSuccess(`Saved "${res.data.product_name}" to packaged foods catalog!`);
      await loadProducts(searchQuery);
    } catch (err) {
      setError(err?.message || 'Unable to add packaged product.');
    } finally {
      setSavingManual(false);
    }
  };

  const prod = scannedResult?.product;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Barcode Scanner & Food Product Comparison
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Scan packaged barcodes via camera or manual entry (Open Food Facts +
            verified catalog) and compare nutrition side by side.
          </p>
        </div>
        <Button size="sm" onClick={() => setManualModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Packaged Product
        </Button>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      {/* Barcode Scanner Card */}
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Scan or Enter Barcode (EAN-13 / UPC)
            </label>
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Barcode className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="e.g. 8901058001129 or 8901058851342"
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm"
                />
              </div>
              <Button onClick={() => handleLookup()} loading={lookingUp}>
                Lookup Barcode
              </Button>
              {cameraActive ? (
                <Button variant="danger" onClick={stopBarcodeCamera}>
                  <CameraOff className="h-4 w-4" />
                  Stop Scanner
                </Button>
              ) : (
                <Button variant="secondary" onClick={startBarcodeCamera}>
                  <Camera className="h-4 w-4" />
                  Scan with Camera
                </Button>
              )}
            </div>
          </div>
        </div>

        {cameraActive && (
          <div className="mt-4 max-w-md overflow-hidden rounded-xl bg-slate-900">
            <video ref={videoRef} playsInline muted className="w-full" />
          </div>
        )}

        {/* Scanned Product Details */}
        {scannedResult && !scannedResult.found && (
          <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{scannedResult.message}</p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Tip: Use an 8–14 digit numeric EAN/UPC barcode (or search by product name below).
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  setManualForm((prev) => ({
                    ...prev,
                    barcode: scannedResult.barcode || barcodeInput.trim(),
                  }));
                  setManualModalOpen(true);
                }}
              >
                Add Product Manually
              </Button>
            </div>

            {Array.isArray(scannedResult.search_suggestions) &&
              scannedResult.search_suggestions.length > 0 && (
                <div className="border-t border-amber-200 pt-2.5">
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-amber-800">
                    Popular Catalog Matches You Can Inspect
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {scannedResult.search_suggestions.map((sug) => (
                      <button
                        key={sug.id}
                        type="button"
                        onClick={() => {
                          setBarcodeInput(sug.barcode);
                          handleLookup(sug.barcode);
                        }}
                        className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-amber-100"
                      >
                        {sug.product_name} ({sug.barcode})
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}

        {prod && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <SmartImage
                  src={prod.image_url || getFoodImageUrl(prod.product_name, 'Snacks')}
                  alt={prod.product_name}
                  className="h-16 w-16 shrink-0 rounded-2xl border border-slate-200 bg-white object-cover"
                />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {prod.product_name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {prod.brand || 'Unknown Brand'} • Barcode: {prod.barcode} •
                    Serving: {prod.serving_size || 'Not specified'}
                  </p>
                </div>
              </div>
              <Badge
                tone={
                  prod.nutrition_score >= 75
                    ? 'emerald'
                    : prod.nutrition_score >= 50
                      ? 'amber'
                      : 'rose'
                }
              >
                Nutrition Score: {prod.nutrition_score}/100
              </Badge>
            </div>

            {/* Alerts & Highlights */}
            {prod.health_highlights?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {prod.health_highlights.map((h, i) => {
                  const isWarn = h.toLowerCase().includes('high ');
                  return (
                    <Badge key={i} tone={isWarn ? 'rose' : 'emerald'}>
                      {isWarn && <AlertTriangle className="mr-1 h-3 w-3" />}
                      {h}
                    </Badge>
                  );
                })}
              </div>
            )}

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-white p-3.5 text-xs">
                <p className="mb-2 font-bold text-slate-800">Per Serving</p>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500">Calories</span>
                    <p><NutritionValueCell value={prod.per_serving?.calories} /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Protein</span>
                    <p><NutritionValueCell value={prod.per_serving?.protein} unit="g" /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Sugar</span>
                    <p><NutritionValueCell value={prod.per_serving?.sugar} unit="g" /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Sodium</span>
                    <p><NutritionValueCell value={prod.per_serving?.sodium_mg} unit="mg" /></p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-white p-3.5 text-xs">
                <p className="mb-2 font-bold text-slate-800">Per 100g / 100ml</p>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500">Calories</span>
                    <p><NutritionValueCell value={prod.per_100g?.calories} /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Protein</span>
                    <p><NutritionValueCell value={prod.per_100g?.protein} unit="g" /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Sugar</span>
                    <p><NutritionValueCell value={prod.per_100g?.sugar} unit="g" /></p>
                  </div>
                  <div>
                    <span className="text-slate-500">Sat. Fat</span>
                    <p><NutritionValueCell value={prod.per_100g?.saturated_fat} unit="g" /></p>
                  </div>
                </div>
              </div>
            </div>

            {prod.ingredients_text && (
              <p className="mt-3 text-xs text-slate-600">
                <strong>Ingredients:</strong> {prod.ingredients_text}
              </p>
            )}
            {prod.allergens?.length > 0 && (
              <p className="mt-1 text-xs text-rose-700">
                <strong>Allergens:</strong> {prod.allergens.join(', ')}
              </p>
            )}

            {scannedResult.alternatives?.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-3">
                <p className="text-xs font-bold uppercase text-emerald-700">
                  Healthier Packaged Alternatives
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {scannedResult.alternatives.map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => handleLookup(alt.barcode)}
                      className="rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-emerald-50"
                    >
                      {alt.product_name} ({alt.brand}) — Score {alt.nutrition_score}/100
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Product Comparison Matrix */}
      {comparison && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Scale className="h-4 w-4 text-emerald-600" />
              Packaged Food Comparison
            </h2>
            <Badge tone="emerald">
              Recommended: {comparison.summary?.winner_product_name}
            </Badge>
          </div>
          <ul className="mb-4 space-y-1 text-xs text-slate-700">
            {(comparison.summary?.criteria || []).map((c, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>{c}</span>
              </li>
            ))}
          </ul>

          <div className="overflow-x-auto rounded-xl bg-white p-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4">Metric (per 100g)</th>
                  {comparison.products.map((p) => (
                    <th key={p.id} className="py-2 pr-4 font-bold text-slate-900">
                      {p.product_name}
                      {p.id === comparison.summary?.winner_product_id && (
                        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800">
                          Best Fit
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  ['Nutrition Score', (p) => `${p.nutrition_score}/100`],
                  ['Serving Size', (p) => p.serving_size || 'N/A'],
                  ['Calories', (p) => p.per_100g?.calories ?? 'N/A'],
                  ['Protein (g)', (p) => p.per_100g?.protein ?? 'N/A'],
                  ['Carbs (g)', (p) => p.per_100g?.carbohydrates ?? 'N/A'],
                  ['Total Sugar (g)', (p) => p.per_100g?.sugar ?? 'N/A'],
                  ['Total Fat (g)', (p) => p.per_100g?.fat ?? 'N/A'],
                  ['Saturated Fat (g)', (p) => p.per_100g?.saturated_fat ?? 'N/A'],
                  ['Fiber (g)', (p) => p.per_100g?.fiber ?? 'N/A'],
                  ['Sodium (mg)', (p) => p.per_100g?.sodium_mg ?? 'N/A'],
                  ['Verified Price', (p) => (p.price_inr != null ? formatCurrencyINR(p.price_inr) : 'Unavailable')],
                  ['Ingredients', (p) => p.ingredients_text || 'Not listed'],
                ].map(([label, getter]) => (
                  <tr key={label}>
                    <td className="py-2 pr-4 font-semibold text-slate-700">{label}</td>
                    {comparison.products.map((p) => (
                      <td key={p.id} className="max-w-[220px] py-2 pr-4 text-slate-700">
                        {getter(p)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Search & Select Packaged Products to Compare */}
      <Card>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                loadProducts(e.target.value);
              }}
              placeholder="Search packaged products by name, brand, or barcode..."
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm"
            />
          </div>
          <Button
            onClick={handleRunComparison}
            loading={comparing}
            disabled={selectedIds.length < 2}
          >
            <Scale className="h-4 w-4" />
            Compare Selected ({selectedIds.length})
          </Button>
        </div>

        {loadingList ? (
          <Spinner label="Loading packaged food catalog..." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => {
              const selected = selectedIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    selected
                      ? 'border-emerald-500 bg-emerald-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <SmartImage
                          src={p.image_url || getFoodImageUrl(p.product_name, 'Snacks')}
                          alt={p.product_name}
                          className="h-11 w-11 shrink-0 rounded-xl border border-slate-100 bg-white object-cover"
                        />
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {p.product_name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {p.brand || 'Brand N/A'} • {p.barcode}
                          </p>
                        </div>
                      </div>
                      <Badge
                        tone={
                          p.nutrition_score >= 75
                            ? 'emerald'
                            : p.nutrition_score >= 50
                              ? 'amber'
                              : 'rose'
                        }
                      >
                        {p.nutrition_score}/100
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      100g: {p.per_100g?.calories ?? '—'} kcal •{' '}
                      {p.per_100g?.protein ?? '—'}g P •{' '}
                      {p.per_100g?.sugar ?? '—'}g sugar
                      {p.price_inr != null ? ` • ${formatCurrencyINR(p.price_inr)}` : ''}
                    </p>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button
                      variant={selected ? 'subtle' : 'secondary'}
                      size="sm"
                      onClick={() => toggleSelectCompare(p.id)}
                      className="flex-1"
                    >
                      {selected ? 'Selected' : 'Select to Compare'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleLookup(p.barcode)}
                    >
                      Inspect
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Manual Product Entry Modal */}
      <Modal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        title="Add Packaged Food Product"
      >
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Barcode
              </label>
              <input
                type="text"
                required
                value={manualForm.barcode}
                onChange={(e) =>
                  setManualForm({ ...manualForm, barcode: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Product Name
              </label>
              <input
                type="text"
                required
                value={manualForm.product_name}
                onChange={(e) =>
                  setManualForm({ ...manualForm, product_name: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Brand
              </label>
              <input
                type="text"
                value={manualForm.brand}
                onChange={(e) =>
                  setManualForm({ ...manualForm, brand: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Serving Size
              </label>
              <input
                type="text"
                value={manualForm.serving_size}
                onChange={(e) =>
                  setManualForm({ ...manualForm, serving_size: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Calories / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.calories_100g}
                onChange={(e) =>
                  setManualForm({ ...manualForm, calories_100g: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Protein / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.protein_100g}
                onChange={(e) =>
                  setManualForm({ ...manualForm, protein_100g: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sugar / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.sugar_100g}
                onChange={(e) =>
                  setManualForm({ ...manualForm, sugar_100g: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sat. Fat / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.saturated_fat_100g}
                onChange={(e) =>
                  setManualForm({
                    ...manualForm,
                    saturated_fat_100g: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fiber / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.fiber_100g}
                onChange={(e) =>
                  setManualForm({ ...manualForm, fiber_100g: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sodium mg / 100g
              </label>
              <input
                type="number"
                step="0.1"
                value={manualForm.sodium_mg_100g}
                onChange={(e) =>
                  setManualForm({ ...manualForm, sodium_mg_100g: e.target.value })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Product Image URL (optional)
              </label>
              <input
                type="url"
                value={manualForm.image_url}
                onChange={(e) =>
                  setManualForm({ ...manualForm, image_url: e.target.value })
                }
                placeholder="https://... or /images/foods/snack.svg"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setManualModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingManual}>
              Save Product
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
