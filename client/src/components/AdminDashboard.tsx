import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  adminAddCompatibleModel,
  adminBulkImport,
  adminCreateBrand,
  adminCreateCombo,
  adminDeleteBrand,
  adminDeleteCombo,
  adminDetectDuplicates,
  adminDownloadExport,
  adminGetAnalytics,
  adminGetImportReport,
  adminListBrands,
  adminListCombos,
  adminListCorrections,
  adminLogin,
  adminMergeCombos,
  adminRemoveCompatibility,
  adminRenameBrand,
  adminResolveCorrection,
  adminUpdateCombo,
  adminVerifyTarget,
  fetchComboById,
} from '../lib/api';
import type {
  AdminAnalyticsOverview,
  AdminComboRow,
  ComboResult,
  ImportReport,
  PendingCorrectionRow,
  VerificationStatus,
} from '../lib/types';

type AdminTab = 'combos' | 'analytics' | 'brands' | 'import' | 'duplicates' | 'corrections';

const SESSION_KEY = 'ucf_admin_token';

export function AdminDashboard({ onBack }: { onBack: () => void }) {
  const [token, setToken] = useState<string>(() => sessionStorage.getItem(SESSION_KEY) || '');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('combos');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Combos tab state
  const [comboSearch, setComboSearch] = useState('');
  const [combos, setCombos] = useState<AdminComboRow[]>([]);
  const [combosTotal, setCombosTotal] = useState(0);
  const [selectedCombo, setSelectedCombo] = useState<ComboResult | null>(null);

  // New / Edit Combo form
  const [editingComboId, setEditingComboId] = useState<number | null>(null);
  const [comboName, setComboName] = useState('');
  const [comboCode, setComboCode] = useState('');
  const [comboDesc, setComboDesc] = useState('');
  const [comboSource, setComboSource] = useState('admin_manual');
  const [comboStatus, setComboStatus] = useState<VerificationStatus>('verified');

  // Add model form
  const [mBrand, setMBrand] = useState('');
  const [mName, setMName] = useState('');
  const [mNumber, setMNumber] = useState('');
  const [mAliases, setMAliases] = useState('');

  // Brands tab state
  const [brands, setBrands] = useState<
    Array<{ id: number; brand_name: string; model_count: number; combo_count: number }>
  >([]);
  const [newBrand, setNewBrand] = useState('');

  // Import/Export tab state
  const [importFormat, setImportFormat] = useState<'csv' | 'json'>('csv');
  const [csvKind, setCsvKind] = useState<'flat' | 'combos' | 'models' | 'compatibility'>('flat');
  const [importContent, setImportContent] = useState('');
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [importing, setImporting] = useState(false);

  // Duplicates tab state
  const [duplicates, setDuplicates] = useState<{
    duplicateCombos: Array<{ compact_key: string; count: number; entries: Array<{ id: number; comboName: string; comboCode: string }> }>;
    duplicateModels: Array<{ brand_name: string; compact_key: string; count: number; entries: Array<{ id: number; modelName: string; modelNumber: string }> }>;
    overlappingCombos: Array<{
      shared_models: number;
      combo_a_id: number;
      combo_a_name: string;
      combo_a_code: string;
      combo_a_models: number;
      combo_b_id: number;
      combo_b_name: string;
      combo_b_code: string;
      combo_b_models: number;
    }>;
  } | null>(null);

  // Corrections tab state
  const [corrections, setCorrections] = useState<PendingCorrectionRow[]>([]);

  // Analytics & Capacity tab state
  const [analytics, setAnalytics] = useState<AdminAnalyticsOverview | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const flash = (kind: 'ok' | 'err', text: string) => {
    setStatusMsg({ kind, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const loadCombos = useCallback(async () => {
    if (!token) return;
    try {
      const res = await adminListCombos(token, comboSearch, 50, 0);
      setCombos(res.items);
      setCombosTotal(res.total);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load combos.');
    }
  }, [token, comboSearch]);

  const loadSelectedCombo = async (id: number) => {
    try {
      const full = await fetchComboById(id);
      setSelectedCombo(full);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load combo details.');
    }
  };

  const loadBrands = useCallback(async () => {
    if (!token) return;
    try {
      setBrands(await adminListBrands(token));
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load brands.');
    }
  }, [token]);

  const loadDuplicates = useCallback(async () => {
    if (!token) return;
    try {
      setDuplicates(await adminDetectDuplicates(token));
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to detect duplicates.');
    }
  }, [token]);

  const loadCorrections = useCallback(async () => {
    if (!token) return;
    try {
      setCorrections(await adminListCorrections(token, 'all'));
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load corrections.');
    }
  }, [token]);

  const loadAnalytics = useCallback(async () => {
    if (!token) return;
    setAnalyticsLoading(true);
    try {
      setAnalytics(await adminGetAnalytics(token, 14));
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load traffic analytics.');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (tab === 'combos') loadCombos();
    if (tab === 'analytics') loadAnalytics();
    if (tab === 'brands') loadBrands();
    if (tab === 'duplicates') loadDuplicates();
    if (tab === 'corrections') loadCorrections();
    if (tab === 'import') {
      adminGetImportReport(token).then(setImportReport).catch(() => {});
    }
  }, [token, tab, loadCombos, loadAnalytics, loadBrands, loadDuplicates, loadCorrections]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setAuthError('');
    try {
      const res = await adminLogin(password);
      sessionStorage.setItem(SESSION_KEY, res.token);
      setToken(res.token);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setToken('');
  };

  const handleSaveCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingComboId) {
        await adminUpdateCombo(token, editingComboId, {
          comboName,
          comboCode,
          description: comboDesc,
          verificationStatus: comboStatus,
          source: comboSource,
        });
        flash('ok', 'Combo updated successfully.');
        if (selectedCombo?.id === editingComboId) await loadSelectedCombo(editingComboId);
      } else {
        await adminCreateCombo(token, {
          comboName,
          comboCode,
          description: comboDesc,
          verificationStatus: comboStatus,
          source: comboSource,
        });
        flash('ok', 'Universal combo created.');
      }
      setEditingComboId(null);
      setComboName('');
      setComboCode('');
      setComboDesc('');
      loadCombos();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save combo.');
    }
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCombo) return;
    try {
      await adminAddCompatibleModel(token, selectedCombo.id, {
        brandName: mBrand,
        modelName: mName,
        modelNumber: mNumber,
        aliases: mAliases,
        verificationStatus: selectedCombo.verificationStatus,
        source: 'admin_manual',
      });
      setMBrand('');
      setMName('');
      setMNumber('');
      setMAliases('');
      await loadSelectedCombo(selectedCombo.id);
      loadCombos();
      flash('ok', 'Compatible mobile model added.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to add model.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportContent(text);
    if (file.name.toLowerCase().endsWith('.json')) setImportFormat('json');
    else setImportFormat('csv');
  };

  const handleRunImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importContent.trim()) return;
    setImporting(true);
    try {
      const rep = await adminBulkImport(token, {
        format: importFormat,
        csvKind,
        content: importContent,
      });
      setImportReport(rep);
      flash(
        'ok',
        `Import complete: ${rep.summary.combosInserted} combos, ${rep.summary.linksInserted} links inserted.`,
      );
      loadCombos();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-white text-black flex items-center justify-center p-4">
        <div className="w-full max-w-md border-2 border-black p-6 sm:p-8 bg-white">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold underline mb-6 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Search
          </button>
          <h1 className="text-xl font-extrabold tracking-tight">ADMIN DASHBOARD</h1>
          <p className="mt-1 text-xs text-neutral-600">
            Manage universal display combos, compatible models, bulk imports, and verifications.
          </p>
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5">
                Admin Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password..."
                required
                className="w-full border border-black px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-black/20"
              />
            </div>
            {authError && <p className="text-xs font-semibold text-red-700">{authError}</p>}
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full bg-black text-white py-2.5 text-sm font-semibold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
            >
              {loggingIn ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-black overflow-x-hidden">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-black pb-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 border border-black px-3 py-1.5 text-xs font-semibold hover:bg-black hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Search UI
            </button>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">
                ADMIN DASHBOARD
              </h1>
              <p className="text-xs text-neutral-500">
                Universal Display Combo Database Management
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 border border-neutral-300 px-3 py-1.5 text-xs font-semibold hover:border-black cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </header>

        {/* Flash message */}
        {statusMsg && (
          <div
            className={`border px-4 py-2.5 text-xs font-semibold ${
              statusMsg.kind === 'ok'
                ? 'border-black bg-neutral-50 text-black'
                : 'border-red-700 bg-red-50 text-red-800'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Navigation Tabs */}
        <nav className="flex flex-wrap gap-1 border-b border-neutral-200 pb-2">
          {(
            [
              { id: 'combos', label: 'Combos & Models' },
              { id: 'analytics', label: 'Traffic & Capacity' },
              { id: 'brands', label: 'Brands' },
              { id: 'import', label: 'Import / Export' },
              { id: 'duplicates', label: 'Detect Duplicates' },
              { id: 'corrections', label: 'Pending Corrections' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 text-xs font-semibold border transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-black bg-black text-white'
                  : 'border-neutral-300 bg-white text-neutral-700 hover:border-black'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* TAB 1: COMBOS & MODELS */}
        {tab === 'combos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: List & Search */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-neutral-500" />
                  <input
                    type="text"
                    value={comboSearch}
                    onChange={(e) => setComboSearch(e.target.value)}
                    placeholder="Filter combos by name or code..."
                    className="w-full border border-black pl-9 pr-3 py-2 text-sm focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadCombos}
                  className="border border-black px-3 py-2 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs text-neutral-500">
                Showing {combos.length} of {combosTotal} universal combos
              </div>

              <div className="border border-neutral-200 divide-y divide-neutral-200 max-h-[600px] overflow-y-auto">
                {combos.map((c) => (
                  <div
                    key={c.id}
                    className={`p-3 flex items-center justify-between gap-3 ${
                      selectedCombo?.id === c.id ? 'bg-neutral-100' : 'hover:bg-neutral-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadSelectedCombo(c.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="font-bold text-sm truncate">{c.combo_name}</div>
                      <div className="text-xs text-neutral-500 font-mono">
                        {c.combo_code} · {c.model_count} models · {c.verification_status}
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const next = c.verification_status === 'verified' ? 'unverified' : 'verified';
                          await adminVerifyTarget(token, 'combo', c.id, next);
                          loadCombos();
                          if (selectedCombo?.id === c.id) loadSelectedCombo(c.id);
                          flash('ok', `Marked as ${next}.`);
                        }}
                        className="border border-neutral-300 px-2 py-1 text-[11px] font-semibold hover:border-black cursor-pointer"
                      >
                        {c.verification_status === 'verified' ? 'Unverify' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingComboId(c.id);
                          setComboName(c.combo_name);
                          setComboCode(c.combo_code);
                          setComboDesc(c.description);
                          setComboSource(c.source);
                          setComboStatus(c.verification_status);
                        }}
                        className="border border-neutral-300 px-2 py-1 text-[11px] font-semibold hover:border-black cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`Delete combo "${c.combo_name}"?`)) return;
                          await adminDeleteCombo(token, c.id);
                          if (selectedCombo?.id === c.id) setSelectedCombo(null);
                          loadCombos();
                          flash('ok', 'Combo deleted.');
                        }}
                        className="border border-neutral-300 p-1 text-neutral-600 hover:border-black hover:text-black cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Create/Edit Form & Selected Combo Models */}
            <div className="lg:col-span-5 space-y-6">
              <form onSubmit={handleSaveCombo} className="border border-black p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider">
                    {editingComboId ? 'Edit Universal Combo' : 'Add Universal Combo'}
                  </h2>
                  {editingComboId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingComboId(null);
                        setComboName('');
                        setComboCode('');
                        setComboDesc('');
                      }}
                      className="text-xs underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={comboName}
                  onChange={(e) => setComboName(e.target.value)}
                  placeholder="Combo Name (e.g., Vivo Y11)"
                  required
                  className="w-full border border-neutral-300 px-3 py-1.5 text-sm focus:border-black focus:outline-none"
                />
                <input
                  type="text"
                  value={comboCode}
                  onChange={(e) => setComboCode(e.target.value)}
                  placeholder="Combo Code / Identifier (e.g., Vivo y11)"
                  required
                  className="w-full border border-neutral-300 px-3 py-1.5 text-sm font-mono focus:border-black focus:outline-none"
                />
                <input
                  type="text"
                  value={comboDesc}
                  onChange={(e) => setComboDesc(e.target.value)}
                  placeholder="Description (display combo notes)"
                  className="w-full border border-neutral-300 px-3 py-1.5 text-sm focus:border-black focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={comboStatus}
                    onChange={(e) => setComboStatus(e.target.value as VerificationStatus)}
                    className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                  >
                    <option value="verified">Verified</option>
                    <option value="unverified">Unverified</option>
                    <option value="pending_correction">Pending Correction</option>
                  </select>
                  <input
                    type="text"
                    value={comboSource}
                    onChange={(e) => setComboSource(e.target.value)}
                    placeholder="Source"
                    className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 bg-black text-white py-2 text-xs font-semibold hover:bg-neutral-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingComboId ? 'Update Combo' : 'Create Universal Combo'}
                </button>
              </form>

              {selectedCombo && (
                <div className="border border-black p-4 space-y-4">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Managing Compatible Models
                    </div>
                    <h3 className="text-base font-bold">{selectedCombo.comboName}</h3>
                    <p className="text-xs text-neutral-500 font-mono">
                      Code: {selectedCombo.comboCode} · {selectedCombo.totalCompatibleModels} models
                    </p>
                  </div>

                  <form onSubmit={handleAddModel} className="space-y-2 border-t border-neutral-200 pt-3">
                    <div className="text-xs font-semibold">Add Compatible Mobile Model</div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={mBrand}
                        onChange={(e) => setMBrand(e.target.value)}
                        placeholder="Brand (e.g., Vivo)"
                        required
                        className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                      />
                      <input
                        type="text"
                        value={mName}
                        onChange={(e) => setMName(e.target.value)}
                        placeholder="Model (e.g., Vivo Y12)"
                        required
                        className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={mNumber}
                        onChange={(e) => setMNumber(e.target.value)}
                        placeholder="Model No. (optional)"
                        className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                      />
                      <input
                        type="text"
                        value={mAliases}
                        onChange={(e) => setMAliases(e.target.value)}
                        placeholder="Aliases (optional)"
                        className="border border-neutral-300 px-2.5 py-1.5 text-xs focus:border-black focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full bg-black text-white py-1.5 text-xs font-semibold hover:bg-neutral-800 cursor-pointer"
                    >
                      Add Compatible Model
                    </button>
                  </form>

                  <div className="max-h-64 overflow-y-auto border border-neutral-200 divide-y divide-neutral-200">
                    {selectedCombo.compatibleModels.map((m) => (
                      <div
                        key={m.compatibilityId}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-neutral-500 mr-1.5">
                            {m.brandName}
                          </span>
                          <span className="font-medium text-black">{m.modelName}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const next =
                                m.verificationStatus === 'verified' ? 'unverified' : 'verified';
                              await adminVerifyTarget(
                                token,
                                'compatibility',
                                m.compatibilityId,
                                next,
                              );
                              await loadSelectedCombo(selectedCombo.id);
                            }}
                            className="border border-neutral-300 px-1.5 py-0.5 text-[10px] hover:border-black cursor-pointer"
                          >
                            {m.verificationStatus === 'verified' ? 'Verified' : 'Verify'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminRemoveCompatibility(token, m.compatibilityId);
                              await loadSelectedCombo(selectedCombo.id);
                              loadCombos();
                            }}
                            className="p-1 text-neutral-500 hover:text-black cursor-pointer"
                            title="Remove model"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: BRANDS */}
        {tab === 'brands' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newBrand.trim()) return;
                try {
                  await adminCreateBrand(token, newBrand);
                  setNewBrand('');
                  loadBrands();
                  flash('ok', 'Brand added.');
                } catch (err) {
                  flash('err', err instanceof Error ? err.message : 'Failed to add brand.');
                }
              }}
              className="flex gap-2 max-w-md"
            >
              <input
                type="text"
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
                placeholder="New brand name..."
                className="flex-1 border border-black px-3 py-2 text-sm focus:outline-none"
              />
              <button
                type="submit"
                className="bg-black text-white px-4 py-2 text-xs font-semibold hover:bg-neutral-800 cursor-pointer"
              >
                Add Brand
              </button>
            </form>

            <div className="border border-neutral-200 overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase tracking-wider">
                    <th className="py-2.5 px-3">Brand</th>
                    <th className="py-2.5 px-3">Models</th>
                    <th className="py-2.5 px-3">Combos</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {brands.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 px-3 font-semibold">{b.brand_name}</td>
                      <td className="py-2 px-3 font-mono text-xs">{b.model_count}</td>
                      <td className="py-2 px-3 font-mono text-xs">{b.combo_count}</td>
                      <td className="py-2 px-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const next = prompt(`Rename "${b.brand_name}" to:`, b.brand_name);
                            if (!next || next === b.brand_name) return;
                            try {
                              await adminRenameBrand(token, b.id, next);
                              loadBrands();
                              flash('ok', 'Brand renamed.');
                            } catch (err) {
                              flash('err', err instanceof Error ? err.message : 'Rename failed.');
                            }
                          }}
                          className="border border-neutral-300 px-2 py-1 text-xs hover:border-black cursor-pointer"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminDeleteBrand(token, b.id);
                              loadBrands();
                              flash('ok', 'Brand deleted.');
                            } catch (err) {
                              flash('err', err instanceof Error ? err.message : 'Delete failed.');
                            }
                          }}
                          className="border border-neutral-300 px-2 py-1 text-xs hover:border-black cursor-pointer"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: IMPORT / EXPORT */}
        {tab === 'import' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleRunImport} className="border border-black p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                  <Upload className="w-4 h-4" />
                  Bulk Import CSV / JSON
                </h2>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => adminDownloadExport(token, 'csv')}
                    className="inline-flex items-center gap-1 border border-black px-2.5 py-1 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => adminDownloadExport(token, 'json')}
                    className="inline-flex items-center gap-1 border border-black px-2.5 py-1 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Format</label>
                  <select
                    value={importFormat}
                    onChange={(e) => setImportFormat(e.target.value as 'csv' | 'json')}
                    className="w-full border border-neutral-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="csv">CSV</option>
                    <option value="json">JSON</option>
                  </select>
                </div>
                {importFormat === 'csv' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">CSV Schema</label>
                    <select
                      value={csvKind}
                      onChange={(e) => setCsvKind(e.target.value as typeof csvKind)}
                      className="w-full border border-neutral-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="flat">Combined (combo + brand + model)</option>
                      <option value="combos">universal_combos.csv</option>
                      <option value="models">mobile_models.csv</option>
                      <option value="compatibility">combo_compatibility.csv</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Upload CSV or JSON file</label>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={handleImportFile}
                  className="text-xs file:mr-3 file:border file:border-black file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold hover:file:bg-neutral-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Or paste CSV / JSON content</label>
                <textarea
                  rows={8}
                  value={importContent}
                  onChange={(e) => setImportContent(e.target.value)}
                  placeholder="combo_name,combo_code,brand_name,model_name,model_number,verification_status,source"
                  className="w-full border border-neutral-300 p-2.5 font-mono text-xs focus:border-black focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={importing}
                className="w-full bg-black text-white py-2.5 text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
              >
                {importing ? 'Validating & Importing...' : 'Validate & Import into PostgreSQL'}
              </button>
            </form>

            {/* Import Report */}
            <div className="border border-neutral-300 p-5 space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                Latest Import Report
              </h2>
              {!importReport ? (
                <p className="text-xs text-neutral-500">
                  Run a bulk import or CLI CSV import to view the validation and duplicate report.
                </p>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Combos Inserted</div>
                      <div className="text-lg font-bold">{importReport.summary.combosInserted}</div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Models Inserted</div>
                      <div className="text-lg font-bold">{importReport.summary.modelsInserted}</div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Links Inserted</div>
                      <div className="text-lg font-bold">{importReport.summary.linksInserted}</div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Dup Combos</div>
                      <div className="text-lg font-bold">{importReport.summary.combosDuplicateSkipped}</div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Dup Models</div>
                      <div className="text-lg font-bold">{importReport.summary.modelsDuplicateMerged}</div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Rejected / Errors</div>
                      <div className="text-lg font-bold">{importReport.summary.errorsCount}</div>
                    </div>
                  </div>
                  <div className="text-neutral-500 font-mono">
                    Duration: {importReport.durationMs}ms · Finished: {importReport.finishedAt}
                  </div>
                  {importReport.errors.length > 0 && (
                    <div className="border border-neutral-200 p-2.5 max-h-48 overflow-y-auto space-y-1">
                      <div className="font-semibold">Validation / Rejected Entries</div>
                      {importReport.errors.slice(0, 30).map((er, idx) => (
                        <div key={idx} className="font-mono text-[11px] text-red-700">
                          [{er.file} row {er.row}] {er.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: DUPLICATES */}
        {tab === 'duplicates' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-neutral-600">
                Scans database for normalized near-duplicate combo codes, mobile models, and overlapping combo groups.
              </p>
              <button
                type="button"
                onClick={loadDuplicates}
                className="border border-black px-3 py-1.5 text-xs font-semibold hover:bg-neutral-100 cursor-pointer"
              >
                Re-scan Database
              </button>
            </div>
            {duplicates && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-neutral-200 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider">
                      Near-Duplicate Combos ({duplicates.duplicateCombos.length})
                    </h3>
                    {duplicates.duplicateCombos.length === 0 ? (
                      <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" /> No duplicate combo groups detected.
                      </p>
                    ) : (
                      duplicates.duplicateCombos.map((d) => (
                        <div key={d.compact_key} className="border border-neutral-200 p-2 text-xs">
                          <div className="font-mono font-bold">
                            Key: {d.compact_key} ({d.count})
                          </div>
                          {d.entries.map((e) => (
                            <div key={e.id} className="text-neutral-600">
                              #{e.id} {e.comboName} ({e.comboCode})
                            </div>
                          ))}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="border border-neutral-200 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider">
                      Near-Duplicate Mobile Models ({duplicates.duplicateModels.length})
                    </h3>
                    {duplicates.duplicateModels.length === 0 ? (
                      <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" /> No duplicate mobile models detected.
                      </p>
                    ) : (
                      duplicates.duplicateModels.map((d, i) => (
                        <div key={i} className="border border-neutral-200 p-2 text-xs">
                          <div className="font-mono font-bold">
                            {d.brand_name} · {d.compact_key} ({d.count})
                          </div>
                          {d.entries.map((e) => (
                            <div key={e.id} className="text-neutral-600">
                              #{e.id} {e.modelName} {e.modelNumber ? `(${e.modelNumber})` : ''}
                            </div>
                          ))}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Overlapping Combos with 1-Click Merge */}
                <div className="border border-neutral-200 p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    Overlapping Combos Sharing 3+ Models ({duplicates.overlappingCombos.length})
                  </h3>
                  {duplicates.overlappingCombos.length === 0 ? (
                    <p className="text-xs text-neutral-500">No overlapping combo pairs found.</p>
                  ) : (
                    <div className="divide-y divide-neutral-200 max-h-96 overflow-y-auto border border-neutral-200">
                      {duplicates.overlappingCombos.map((ov) => (
                        <div
                          key={`${ov.combo_a_id}-${ov.combo_b_id}`}
                          className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div>
                              <span className="font-bold">{ov.combo_a_name}</span>{' '}
                              <span className="text-neutral-500">({ov.combo_a_models} models)</span>
                              <span className="mx-2 text-neutral-400">↔</span>
                              <span className="font-bold">{ov.combo_b_name}</span>{' '}
                              <span className="text-neutral-500">({ov.combo_b_models} models)</span>
                            </div>
                            <div className="text-[11px] font-mono text-neutral-500">
                              Shared models: {ov.shared_models}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await adminMergeCombos(token, ov.combo_b_id, ov.combo_a_id);
                                flash('ok', `Merged "${ov.combo_b_name}" into "${ov.combo_a_name}".`);
                                loadDuplicates();
                                loadCombos();
                              }}
                              className="border border-black bg-black text-white px-2.5 py-1 text-[11px] font-semibold hover:bg-neutral-800 cursor-pointer"
                            >
                              Keep A
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await adminMergeCombos(token, ov.combo_a_id, ov.combo_b_id);
                                flash('ok', `Merged "${ov.combo_a_name}" into "${ov.combo_b_name}".`);
                                loadDuplicates();
                                loadCombos();
                              }}
                              className="border border-black bg-white text-black px-2.5 py-1 text-[11px] font-semibold hover:bg-neutral-100 cursor-pointer"
                            >
                              Keep B
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: PENDING CORRECTIONS */}
        {tab === 'corrections' && (
          <div className="space-y-3">
            {corrections.length === 0 ? (
              <div className="border border-neutral-200 p-6 text-center text-xs text-neutral-500">
                No pending corrections submitted yet.
              </div>
            ) : (
              corrections.map((c) => (
                <div
                  key={c.id}
                  className="border border-neutral-300 p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span className="font-bold uppercase">{c.correction_type}</span>
                      <span className="border border-neutral-300 px-1.5 py-0.5 text-[10px] uppercase">
                        {c.status}
                      </span>
                      {c.combo_name && (
                        <span className="font-mono text-neutral-600">
                          Combo: {c.combo_name} ({c.combo_code})
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium">{c.notes || 'No notes provided.'}</p>
                  </div>
                  {c.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveCorrection(token, c.id, 'approved');
                          loadCorrections();
                          flash('ok', 'Correction approved.');
                        }}
                        className="inline-flex items-center gap-1 bg-black text-white px-3 py-1 text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveCorrection(token, c.id, 'rejected');
                          loadCorrections();
                          flash('ok', 'Correction dismissed.');
                        }}
                        className="border border-neutral-300 px-3 py-1 text-xs font-semibold hover:border-black cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 6: TRAFFIC & SERVER CAPACITY */}
        {tab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold uppercase tracking-wide flex items-center gap-2">
                  <BarChart3 className="w-4 h-4" />
                  Traffic, Top Searches &amp; Server Capacity
                </h2>
                <p className="text-xs text-neutral-500">
                  Privacy-safe aggregate counters (no personal IPs stored) and live server headroom.
                </p>
              </div>
              <button
                type="button"
                onClick={loadAnalytics}
                disabled={analyticsLoading}
                className="inline-flex items-center gap-1.5 border border-black px-3 py-1.5 text-xs font-semibold hover:bg-neutral-100 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {analytics && (
              <>
                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="border border-neutral-300 bg-neutral-50 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Page Visits
                    </div>
                    <div className="mt-1 text-2xl font-extrabold font-mono">
                      {analytics.summary.today.pageViews.toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs text-neutral-600">
                      Today · {analytics.summary.last7Days.pageViews.toLocaleString()} last 7d ·{' '}
                      {analytics.summary.allTime.pageViews.toLocaleString()} total
                    </div>
                  </div>

                  <div className="border border-neutral-300 bg-neutral-50 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Search Queries
                    </div>
                    <div className="mt-1 text-2xl font-extrabold font-mono">
                      {analytics.summary.today.searchRequests.toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs text-neutral-600">
                      Today · {analytics.summary.last7Days.searchRequests.toLocaleString()} last 7d ·{' '}
                      {analytics.summary.allTime.searchRequests.toLocaleString()} total
                    </div>
                  </div>

                  <div className="border border-neutral-300 bg-neutral-50 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Combo &amp; Model Views
                    </div>
                    <div className="mt-1 text-2xl font-extrabold font-mono">
                      {(
                        analytics.summary.today.comboViews + analytics.summary.today.modelViews
                      ).toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs text-neutral-600">
                      {analytics.summary.last7Days.comboViews + analytics.summary.last7Days.modelViews}{' '}
                      last 7d
                    </div>
                  </div>

                  <div className="border border-neutral-300 bg-neutral-50 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Zero-Result Searches
                    </div>
                    <div className="mt-1 text-2xl font-extrabold font-mono">
                      {analytics.summary.today.zeroResultSearches.toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs text-neutral-600">
                      Today · {analytics.summary.last7Days.zeroResultSearches.toLocaleString()} last 7d
                    </div>
                  </div>
                </div>

                {/* Live Server Capacity & Scaling Status */}
                <div className="border border-black p-4 space-y-3 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                      <Server className="w-4 h-4" />
                      Server Capacity &amp; Scaling Monitor
                    </h3>
                    <span
                      className={`px-2.5 py-0.5 text-[11px] font-bold uppercase border ${
                        analytics.serverCapacity.statusLevel === 'healthy'
                          ? 'border-black bg-black text-white'
                          : 'border-red-700 bg-red-50 text-red-800'
                      }`}
                    >
                      {analytics.serverCapacity.statusLevel === 'healthy'
                        ? 'Healthy Headroom'
                        : analytics.serverCapacity.statusLevel === 'watch'
                          ? 'Watch Load'
                          : 'Scale Server Recommended'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">RAM (RSS / Heap)</div>
                      <div className="font-mono font-bold mt-0.5">
                        {analytics.serverCapacity.memoryRssMb} / {analytics.serverCapacity.heapUsedMb} MB
                      </div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">PG Pool</div>
                      <div className="font-mono font-bold mt-0.5">
                        {analytics.serverCapacity.pgPoolTotal}/{analytics.serverCapacity.pgPoolMax} (
                        {analytics.serverCapacity.pgPoolWaiting} wait)
                      </div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">DB Storage</div>
                      <div className="font-mono font-bold mt-0.5">
                        {analytics.serverCapacity.databaseSizeMb} MB
                      </div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Server Uptime</div>
                      <div className="font-mono font-bold mt-0.5">
                        {Math.floor(analytics.serverCapacity.uptimeSeconds / 3600)}h{' '}
                        {Math.floor((analytics.serverCapacity.uptimeSeconds % 3600) / 60)}m
                      </div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">DB Records</div>
                      <div className="font-mono font-bold mt-0.5">
                        {analytics.serverCapacity.totalCombos} combos /{' '}
                        {analytics.serverCapacity.totalModels} models
                      </div>
                    </div>
                    <div className="border border-neutral-200 p-2.5">
                      <div className="text-neutral-500">Pending Queue</div>
                      <div className="font-mono font-bold mt-0.5">
                        {analytics.serverCapacity.pendingCorrections} requests
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs text-neutral-700">
                    {analytics.serverCapacity.scaleHints.map((hint, i) => (
                      <div key={i} className="flex items-start gap-2">
                        <Activity className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{hint}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top Queries & Missing / Zero-Result Queries */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="border border-neutral-300 p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider">
                      Top Searched Models &amp; Combos
                    </h3>
                    {analytics.topQueries.length === 0 ? (
                      <p className="text-xs text-neutral-500">No search queries recorded yet.</p>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-neutral-200 text-left text-neutral-500">
                            <th className="py-1.5 font-semibold">Query</th>
                            <th className="py-1.5 font-semibold text-right">Searches</th>
                            <th className="py-1.5 font-semibold text-right">Last Matches</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {analytics.topQueries.map((q) => (
                            <tr key={q.query}>
                              <td className="py-1.5 font-mono font-medium">{q.query}</td>
                              <td className="py-1.5 text-right font-mono">{q.searchCount}</td>
                              <td className="py-1.5 text-right font-mono">{q.lastResultCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div className="border border-neutral-300 p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider">
                      Zero-Result Searches (Models to Add)
                    </h3>
                    {analytics.zeroResultQueries.length === 0 ? (
                      <p className="text-xs text-neutral-500">
                        No unmatched search queries recorded yet.
                      </p>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-neutral-200 text-left text-neutral-500">
                            <th className="py-1.5 font-semibold">Missing Model / Query</th>
                            <th className="py-1.5 font-semibold text-right">Misses</th>
                            <th className="py-1.5 font-semibold text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {analytics.zeroResultQueries.map((q) => (
                            <tr key={q.query}>
                              <td className="py-1.5 font-mono font-medium">{q.query}</td>
                              <td className="py-1.5 text-right font-mono font-bold">
                                {q.zeroResultCount}
                              </td>
                              <td className="py-1.5 text-right font-mono">{q.searchCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Daily Traffic Log (Last 14 Days) */}
                <div className="border border-neutral-300 p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    Daily Traffic Breakdown (Last 14 Days)
                  </h3>
                  {analytics.daily.length === 0 ? (
                    <p className="text-xs text-neutral-500">No daily activity logged yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-neutral-200 text-left text-neutral-500">
                            <th className="py-1.5 font-semibold">Date</th>
                            <th className="py-1.5 font-semibold text-right">Visits</th>
                            <th className="py-1.5 font-semibold text-right">Searches</th>
                            <th className="py-1.5 font-semibold text-right">Combo Views</th>
                            <th className="py-1.5 font-semibold text-right">Model Views</th>
                            <th className="py-1.5 font-semibold text-right">Zero-Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 font-mono">
                          {analytics.daily.map((d) => (
                            <tr key={d.day}>
                              <td className="py-1.5">{d.day}</td>
                              <td className="py-1.5 text-right">{d.pageViews}</td>
                              <td className="py-1.5 text-right">{d.searchRequests}</td>
                              <td className="py-1.5 text-right">{d.comboViews}</td>
                              <td className="py-1.5 text-right">{d.modelViews}</td>
                              <td className="py-1.5 text-right">{d.zeroResultSearches}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
