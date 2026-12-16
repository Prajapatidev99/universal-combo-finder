import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Loader2,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  fetchBrandBySlug,
  fetchBrands,
  fetchComboBySlug,
  fetchModelBySlug,
  fetchSuggestions,
  searchCombos,
  submitCorrection,
  toSeoSlug,
} from '../lib/api';
import { hasOfflineCache } from '../lib/offlineIndex';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
import type {
  BrandSearchResponse,
  BrandsResponse,
  ComboResult,
  MobileToComboMatch,
  SearchResponse,
  SuggestItem,
} from '../lib/types';

type PreloadedSeoData =
  | { kind: 'brand'; slug: string; payload: BrandSearchResponse }
  | { kind: 'model'; slug: string; payload: MobileToComboMatch }
  | { kind: 'combo'; slug: string; payload: ComboResult };

function readPreloadedSeoData(): PreloadedSeoData | null {
  if (typeof document === 'undefined') return null;
  try {
    const el = document.getElementById('__PRELOADED_DATA__');
    if (!el || !el.textContent) return null;
    return JSON.parse(el.textContent) as PreloadedSeoData;
  } catch {
    return null;
  }
}
import { ComboLogo } from './ComboLogo';
import { BrandSvg } from './BrandSvg';
import { ComboResultCard, MobileMatchCard } from './ResultCard';

const EXAMPLE_QUERIES = [
  'Vivo Y12',
  'Samsung A12',
  'Oppo A1k',
  'Redmi 9A',
  'Moto G57',
  'iPhone 16 Pro',
];

const RECENT_STORAGE_KEY = 'ucf_recent_searches';

function readRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}

function ResultSkeleton() {
  return (
    <div
      role="status"
      aria-label="Searching compatibility"
      className="rounded-2xl border border-neutral-200 bg-white shadow-xs overflow-hidden animate-pulse"
    >
      <div className="bg-neutral-900 px-5 py-5 space-y-2.5">
        <div className="h-3 w-40 rounded bg-neutral-700" />
        <div className="h-7 w-64 rounded bg-neutral-700" />
      </div>
      <div className="p-5 space-y-3">
        <div className="h-3 w-48 rounded bg-neutral-200" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-xl border border-neutral-200 bg-neutral-100" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function SearchInterface({
  onNavigate,
  comboRouteSlug,
  modelRouteSlug,
  brandRouteSlug,
}: {
  onNavigate: (path: string) => void;
  comboRouteSlug?: string | null;
  modelRouteSlug?: string | null;
  brandRouteSlug?: string | null;
}) {
  const initialParams = new URLSearchParams(window.location.search);
  const initialQ = initialParams.get('q') || '';
  const initialBrand = initialParams.get('brand') || 'all';
  const isSeoRoute = Boolean(comboRouteSlug || modelRouteSlug || brandRouteSlug);
  const effectiveComboSlug = comboRouteSlug || initialParams.get('combo');

  const preloadedSeo = useMemo(() => readPreloadedSeoData(), []);
  const preloadedBrandPayload =
    brandRouteSlug && preloadedSeo?.kind === 'brand' && preloadedSeo.slug === brandRouteSlug
      ? preloadedSeo.payload
      : null;
  const preloadedComboPayload =
    effectiveComboSlug && preloadedSeo?.kind === 'combo' && preloadedSeo.slug === effectiveComboSlug
      ? preloadedSeo.payload
      : null;
  const preloadedModelPayload =
    modelRouteSlug && preloadedSeo?.kind === 'model' && preloadedSeo.slug === modelRouteSlug
      ? preloadedSeo.payload
      : null;

  const [query, setQuery] = useState(initialQ);
  const [brand, setBrand] = useState(() => preloadedBrandPayload?.brandName || initialBrand);

  const [brandsData, setBrandsData] = useState<BrandsResponse | null>(null);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [data, setData] = useState<SearchResponse | null>(() => preloadedBrandPayload);
  const [sharedCombo, setSharedCombo] = useState<ComboResult | null>(() => preloadedComboPayload);
  const [directModel, setDirectModel] = useState<MobileToComboMatch | null>(() => preloadedModelPayload);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());

  // Missing-model technician request state (shown only in empty state)
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestModel, setRequestModel] = useState('');
  const [requestNotes, setRequestNotes] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestDone, setRequestDone] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // Live autocomplete & offline PWA state
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(-1);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [offlineReady, setOfflineReady] = useState(() => hasOfflineCache());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone === true
    );
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastSearchRef = useRef<{ key: string; startedAt: number } | null>(null);

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const loadBrands = useCallback(async () => {
    setBrandsError(null);
    try {
      setBrandsData(await fetchBrands());
    } catch {
      setBrandsError('Could not load brand filters. Check your connection and try again.');
    }
  }, []);

  useEffect(() => {
    void loadBrands();
  }, [loadBrands]);

  // Online/offline tracking & PWA Add to Home Screen prompt listener
  useEffect(() => {
    const syncCacheFlag = () => {
      setOfflineReady(hasOfflineCache());
    };
    const onOnline = () => {
      setIsOnline(true);
      syncCacheFlag();
    };
    const onOffline = () => {
      setIsOnline(false);
      syncCacheFlag();
    };
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    setQuickToast("Open your browser menu and tap 'Add to Home Screen' or 'Install app'.");
    setTimeout(() => setQuickToast(null), 3500);
  };

  // Live autocomplete suggestions while typing
  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 2) {
      suggestAbortRef.current?.abort();
      setSuggestions([]);
      setActiveSuggestIdx(-1);
      return;
    }

    const timer = setTimeout(() => {
      suggestAbortRef.current?.abort();
      const ctrl = new AbortController();
      suggestAbortRef.current = ctrl;
      fetchSuggestions(clean, brand, ctrl.signal)
        .then((items) => {
          if (!ctrl.signal.aborted) {
            setSuggestions(items);
            setActiveSuggestIdx(-1);
          }
        })
        .catch(() => {});
    }, 110);

    return () => clearTimeout(timer);
  }, [query, brand]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const skippedInitialSeoRef = useRef<{ brand?: string; combo?: string; model?: string }>({});

  // Direct /combo/:slug route
  useEffect(() => {
    if (!effectiveComboSlug) return;
    if (
      preloadedComboPayload &&
      skippedInitialSeoRef.current.combo !== effectiveComboSlug
    ) {
      skippedInitialSeoRef.current.combo = effectiveComboSlug;
      document.title = `${preloadedComboPayload.comboName} Universal Display Combo — UNIVERSAL COMBO FINDER`;
      return;
    }
    setLoading(true);
    setError(null);
    setDirectModel(null);
    fetchComboBySlug(effectiveComboSlug)
      .then((combo) => {
        setSharedCombo(combo);
        setLoading(false);
        document.title = `${combo.comboName} Universal Display Combo — UNIVERSAL COMBO FINDER`;
      })
      .catch((err) => {
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Could not load this combo. Please try again.');
      });
  }, [effectiveComboSlug, preloadedComboPayload]);

  // Direct /model/:slug route
  useEffect(() => {
    if (!modelRouteSlug) return;
    if (
      preloadedModelPayload &&
      skippedInitialSeoRef.current.model !== modelRouteSlug
    ) {
      skippedInitialSeoRef.current.model = modelRouteSlug;
      document.title = `${preloadedModelPayload.brandName} ${preloadedModelPayload.modelName} Universal Display Combo — UNIVERSAL COMBO FINDER`;
      return;
    }
    setLoading(true);
    setError(null);
    setSharedCombo(null);
    fetchModelBySlug(modelRouteSlug)
      .then((m) => {
        setDirectModel(m);
        setLoading(false);
        document.title = `${m.brandName} ${m.modelName} Universal Display Combo — UNIVERSAL COMBO FINDER`;
      })
      .catch((err) => {
        setLoading(false);
        setError(err instanceof Error ? err.message : 'No matching universal combo found.');
      });
  }, [modelRouteSlug, preloadedModelPayload]);

  // Direct /brand/:slug route
  useEffect(() => {
    if (!brandRouteSlug) return;
    if (
      preloadedBrandPayload &&
      skippedInitialSeoRef.current.brand !== brandRouteSlug
    ) {
      skippedInitialSeoRef.current.brand = brandRouteSlug;
      document.title = `${preloadedBrandPayload.brandName} Universal Display Combos — UNIVERSAL COMBO FINDER`;
      return;
    }
    setLoading(true);
    setError(null);
    setSharedCombo(null);
    setDirectModel(null);
    fetchBrandBySlug(brandRouteSlug)
      .then((res) => {
        setBrand(res.brandName);
        setData(res);
        setSelectedIndex(0);
        setLoading(false);
        document.title = `${res.brandName} Universal Display Combos — UNIVERSAL COMBO FINDER`;
      })
      .catch((err) => {
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Brand not found.');
      });
  }, [brandRouteSlug, preloadedBrandPayload]);

  const isActiveSearch = Boolean(query.trim()) || brand !== 'all';

  const executeSearch = useCallback(
    async (qVal: string, brandVal: string, force = false) => {
      const searchKey = `${qVal.trim().toLowerCase()}|${brandVal}`;
      const lastSearch = lastSearchRef.current;
      if (!force && lastSearch?.key === searchKey && Date.now() - lastSearch.startedAt < 1500) return;
      lastSearchRef.current = { key: searchKey, startedAt: Date.now() };
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const res = await searchCombos(
          {
            q: qVal,
            mode: 'auto',
            brand: brandVal,
            verifiedOnly: false,
            limit: 40,
            offset: 0,
          },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setData(res);
          setSelectedIndex(0);
          setLoading(false);
          if (qVal.trim() && (res.mobileMatches.length > 0 || res.comboMatches.length > 0)) {
            saveRecentSearch(qVal);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load results. Please try again.');
        setLoading(false);
      }
    },
    [saveRecentSearch],
  );

  useEffect(() => {
    // When viewing a canonical SEO page (/brand/..., /combo/..., /model/...) without an active typed query, keep that URL intact.
    if (!isSeoRoute) {
      const url = new URL(window.location.href);
      if (query.trim()) url.searchParams.set('q', query.trim());
      else url.searchParams.delete('q');
      if (brand !== 'all') url.searchParams.set('brand', brand);
      else url.searchParams.delete('brand');
      url.searchParams.delete('mode');
      if (!sharedCombo) url.searchParams.delete('combo');
      window.history.replaceState({}, '', url.toString());
    }

    if (query.trim()) {
      document.title = `${query.trim()} Universal Combo — UNIVERSAL COMBO FINDER`;
    } else if (!sharedCombo && !directModel && !brandRouteSlug) {
      document.title = 'UNIVERSAL COMBO FINDER — Universal Mobile Display Combo Compatibility List';
    }

    if (isSeoRoute && !query.trim()) {
      // SEO routes (/brand/..., /combo/..., /model/...) are managed by their dedicated route effects / SSR data
      return;
    }

    if (!query.trim() && brand === 'all') {
      if (!sharedCombo && !directModel) {
        abortRef.current?.abort();
        setData(null);
        setError(null);
        setLoading(false);
        setSelectedIndex(0);
      }
      return;
    }

    const timer = setTimeout(() => {
      executeSearch(query, brand);
    }, 200);

    return () => clearTimeout(timer);
  }, [query, brand, executeSearch, sharedCombo, directModel, isSeoRoute, brandRouteSlug]);

  // Reset empty-state request box when the search query changes
  useEffect(() => {
    setRequestOpen(false);
    setRequestDone(false);
    setRequestError(null);
    setRequestModel(query.trim());
  }, [query]);

  const handleSelectCombo = (comboCode: string) => {
    setSharedCombo(null);
    setDirectModel(null);
    if (isSeoRoute) onNavigate(`/?q=${encodeURIComponent(comboCode)}`);
    setQuery(comboCode);
    setSelectedIndex(0);
  };

  const handleClear = useCallback(() => {
    lastSearchRef.current = null;
    setSharedCombo(null);
    setDirectModel(null);
    setQuery('');
    setBrand('all');
    setSelectedIndex(0);
    if (isSeoRoute) onNavigate('/');
    inputRef.current?.focus();
  }, [isSeoRoute, onNavigate]);

  const activeView = useMemo(() => {
    if (!data) return { kind: 'none' as const, items: [] as never[] };
    const mobiles = data.mobileMatches;
    const combos = data.comboMatches;

    if (!query.trim()) {
      return { kind: 'combo' as const, items: combos };
    }
    if (combos.length > 0 && combos[0].score >= 105 && combos[0].matchType !== 'mobile') {
      return { kind: 'combo' as const, items: combos };
    }
    if (mobiles.length > 0) {
      return { kind: 'mobile' as const, items: mobiles };
    }
    return { kind: 'combo' as const, items: combos };
  }, [data, query]);

  const totalMatches = activeView.items.length;
  const safeIndex = selectedIndex < totalMatches ? selectedIndex : 0;
  const activeMobile = activeView.kind === 'mobile' ? activeView.items[safeIndex] : null;
  const activeCombo = activeView.kind === 'combo' ? activeView.items[safeIndex] : null;

  // Keyboard shortcuts: / focus search, Esc clear, Left/Right switch matches, Ctrl+Enter / Alt+C copy active combo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }

      if (e.key === 'Escape') {
        if (suggestOpen && suggestions.length > 0) {
          setSuggestOpen(false);
          return;
        }
        if (query || brand !== 'all' || sharedCombo || directModel) {
          handleClear();
        } else {
          inputRef.current?.blur();
        }
        return;
      }

      if ((e.key === 'ArrowLeft' && (!isInput || e.altKey)) && totalMatches > 1) {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
        return;
      }

      if ((e.key === 'ArrowRight' && (!isInput || e.altKey)) && totalMatches > 1) {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(totalMatches - 1, i + 1));
        return;
      }

      if (((e.ctrlKey || e.metaKey) && e.key === 'Enter') || (e.altKey && e.key.toLowerCase() === 'c')) {
        const comboNameToCopy =
          sharedCombo?.comboName ||
          directModel?.combos[0]?.comboName ||
          activeCombo?.comboName ||
          activeMobile?.combos[0]?.comboName;
        if (comboNameToCopy && navigator.clipboard) {
          e.preventDefault();
          navigator.clipboard
            .writeText(comboNameToCopy)
            .then(() => {
              setQuickToast(`Copied: ${comboNameToCopy}`);
              setTimeout(() => setQuickToast(null), 1600);
            })
            .catch(() => {});
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [query, brand, sharedCombo, directModel, totalMatches, activeCombo, activeMobile, handleClear, suggestOpen, suggestions.length]);

  const showCompactHeader = isActiveSearch || Boolean(sharedCombo) || Boolean(directModel);

  const handleMissingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const model = requestModel.trim();
    if (!model) {
      setRequestError('Please enter the mobile model name.');
      return;
    }
    setRequestSubmitting(true);
    setRequestError(null);
    try {
      const details = requestNotes.trim();
      const summary = details ? `Requested model: ${model} | Note: ${details}` : `Requested model: ${model}`;
      await submitCorrection({
        correctionType: 'add_model',
        proposedData: {
          requestedModel: model,
          searchQuery: query.trim() || null,
          brand: brand !== 'all' ? brand : null,
        },
        notes: summary.slice(0, 500),
      });
      setRequestDone(true);
      setRequestOpen(false);
    } catch (err) {
      setRequestError(err instanceof Error ? err.message : 'Unable to submit request. Please try again.');
    } finally {
      setRequestSubmitting(false);
    }
  };

  return (
    <div className="app-shell min-h-dvh text-neutral-950 flex flex-col overflow-x-clip">
      {/* Compact Brand Header */}
      <header className="shrink-0 bg-white/95 backdrop-blur-xs border-b border-neutral-200/90">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-3 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={handleClear}
            className="flex items-center gap-3 shrink-0 text-left cursor-pointer"
          >
            <ComboLogo size={34} />
            <div className="min-w-0">
              <h1 className="text-sm min-[380px]:text-base sm:text-lg font-extrabold tracking-tight text-black leading-none">
                UNIVERSAL COMBO FINDER
              </h1>
              <p className="mt-1 text-xs text-neutral-600 truncate">
                Find universal display combos and compatible mobile models instantly.
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="shrink-0 rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-1 text-[11px] font-semibold text-neutral-800">
                {offlineReady ? 'Offline Cache Active' : 'Offline'}
              </span>
            )}
            {!isStandalone && (
              <button
                type="button"
                onClick={handleInstallClick}
                title="Install Universal Combo Finder on your device home screen"
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-900 bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-neutral-800 active:scale-[0.98] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Add to Home Screen</span>
                <span className="sm:hidden">Install App</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        className={`flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 flex flex-col ${
          showCompactHeader ? 'py-4 sm:py-5' : 'py-8 sm:py-12 justify-center'
        }`}
      >
        {/* Dynamic Search Grid: 2-column on landing, full-width compact bar when showing results */}
        <section
          aria-label="Universal display combo search"
          className={`grid w-full grid-cols-1 items-stretch gap-4 ${
            showCompactHeader ? '' : 'lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6'
          }`}
        >
          <div
            className={`rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_-14px_rgba(0,0,0,0.08)] transition-all ${
              showCompactHeader ? 'p-3.5 sm:p-4' : 'p-5 sm:p-8'
            }`}
          >
            {!showCompactHeader && (
              <div className="mb-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-neutral-500">
                  Universal Display Compatibility
                </p>
                <h2 className="mt-1.5 text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] text-black">
                  Find a matching combo
                </h2>
                <p className="mt-2 max-w-2xl text-sm sm:text-base leading-relaxed text-neutral-600">
                  Enter any phone model, device code, or universal combo name to view every compatible display model.
                </p>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSuggestOpen(false);
                if (query.trim() || brand !== 'all') executeSearch(query, brand, true);
                else inputRef.current?.focus();
              }}
              className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div ref={searchBoxRef} className="relative min-w-0 flex-1">
                <div className="relative flex min-w-0 items-center rounded-xl border border-neutral-300 bg-neutral-50 transition-colors focus-within:border-black focus-within:bg-white focus-within:ring-2 focus-within:ring-black/10">
                  <Search className="ml-3.5 h-5 w-5 shrink-0 text-neutral-500" aria-hidden="true" />
                  <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    onFocus={() => {
                      if (suggestions.length > 0) setSuggestOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (!suggestOpen || suggestions.length === 0) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActiveSuggestIdx((i) => Math.min(suggestions.length - 1, i + 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActiveSuggestIdx((i) => Math.max(-1, i - 1));
                      } else if (e.key === 'Enter' && activeSuggestIdx >= 0) {
                        e.preventDefault();
                        const chosen = suggestions[activeSuggestIdx];
                        if (chosen) {
                          setSuggestOpen(false);
                          setSharedCombo(null);
                          setDirectModel(null);
                          setSelectedIndex(0);
                          setQuery(chosen.query);
                          void executeSearch(chosen.query, brand, true);
                        }
                      } else if (e.key === 'Escape') {
                        setSuggestOpen(false);
                      }
                    }}
                    onChange={(e) => {
                      setSharedCombo(null);
                      setDirectModel(null);
                      setSelectedIndex(0);
                      setSuggestOpen(true);
                      if (isSeoRoute && e.target.value.trim()) {
                        onNavigate(`/?q=${encodeURIComponent(e.target.value)}`);
                      }
                      setQuery(e.target.value);
                    }}
                    placeholder="Search mobile model or universal combo..."
                    aria-label="Search mobile model or universal combo"
                    aria-expanded={suggestOpen && suggestions.length > 0}
                    autoComplete="off"
                    enterKeyHint="search"
                    maxLength={100}
                    className={`w-full min-w-0 bg-transparent px-3 text-base font-medium text-black placeholder:text-neutral-400 focus:outline-none ${
                      showCompactHeader ? 'py-2.5 sm:py-3' : 'py-3.5'
                    }`}
                  />
                  {(query || brand !== 'all' || sharedCombo || directModel) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSuggestOpen(false);
                        handleClear();
                      }}
                      aria-label="Clear search"
                      className="mr-2 rounded-full p-1.5 text-neutral-500 hover:bg-neutral-200 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {suggestOpen && suggestions.length > 0 && query.trim().length >= 2 && (
                  <ul
                    role="listbox"
                    aria-label="Model and combo suggestions"
                    className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl border border-neutral-300 bg-white py-1 shadow-xl max-h-72 overflow-y-auto"
                  >
                    {suggestions.map((item, idx) => (
                      <li key={`${item.kind}-${item.label}-${idx}`}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSuggestOpen(false);
                            setSharedCombo(null);
                            setDirectModel(null);
                            setSelectedIndex(0);
                            setQuery(item.query);
                            void executeSearch(item.query, brand, true);
                          }}
                          className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 text-xs sm:text-sm cursor-pointer ${
                            idx === activeSuggestIdx
                              ? 'bg-neutral-900 text-white'
                              : 'text-neutral-900 hover:bg-neutral-100'
                          }`}
                        >
                          <span className="font-semibold truncate">{item.label}</span>
                          <span
                            className={`shrink-0 inline-flex items-center gap-1.5 text-[11px] font-medium ${
                              idx === activeSuggestIdx ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {item.kind === 'model' && <BrandSvg brand={item.sublabel} size={13} />}
                            {item.kind === 'combo' ? `Combo · ${item.sublabel}` : item.sublabel}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {brandsData ? (
                <select
                  value={brand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setSharedCombo(null);
                    setDirectModel(null);
                    setSelectedIndex(0);
                    if (nextBrand === 'all') {
                      if (brandRouteSlug) onNavigate('/');
                      setBrand('all');
                    } else if (brandRouteSlug) {
                      onNavigate(`/brand/${toSeoSlug(nextBrand)}`);
                    } else {
                      setBrand(nextBrand);
                    }
                  }}
                  aria-label="Filter by brand"
                  className={`rounded-xl border border-neutral-300 bg-white px-3.5 text-sm font-semibold text-neutral-900 focus:border-black focus:outline-none focus-visible:ring-2 focus-visible:ring-black/10 cursor-pointer sm:w-44 shrink-0 ${
                    showCompactHeader ? 'py-2.5 sm:py-3' : 'py-3.5'
                  }`}
                >
                  <option value="all">All Brands</option>
                  {brandsData.featured.map((b) => (
                    <option key={b.brandName} value={b.brandName}>
                      {b.brandName}
                    </option>
                  ))}
                  {brandsData.otherCombinedCount > 0 && (
                    <option value="Other brands">Other brands</option>
                  )}
                </select>
              ) : brandsError ? (
                <span role="alert" className="flex items-center gap-2 text-xs text-red-700 px-2">
                  {brandsError}
                  <button type="button" onClick={() => void loadBrands()} className="font-semibold underline">
                    Retry
                  </button>
                </span>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-black px-5 text-sm font-bold text-white transition-colors hover:bg-neutral-800 disabled:cursor-wait disabled:bg-neutral-700 cursor-pointer ${
                  showCompactHeader ? 'py-2.5 sm:py-3' : 'py-3.5'
                }`}
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{loading ? 'Searching…' : 'Search'}</span>
              </button>
            </form>
          </div>

          {!showCompactHeader && (
            <aside className="rounded-2xl border border-neutral-200/90 bg-white/80 p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-xs">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-800">
                  Quick Start
                </h3>
                <p className="mt-1 text-xs text-neutral-600">
                  Tap a model to view its universal display combo.
                </p>
                <div className="mt-3.5 grid grid-cols-2 gap-2">
                  {EXAMPLE_QUERIES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => {
                        setSharedCombo(null);
                        setQuery(ex);
                      }}
                      className="min-h-9 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-left text-xs font-semibold text-neutral-800 transition-colors hover:border-black hover:bg-black hover:text-white cursor-pointer truncate"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {recentSearches.length > 0 && (
                <div className="pt-3 border-t border-neutral-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                      <History className="w-3 h-3" />
                      Recent
                    </span>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[11px] text-neutral-500 hover:text-black underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setSharedCombo(null);
                          setQuery(term);
                        }}
                        className="rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:border-black cursor-pointer"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          )}
        </section>

        {/* Purposeful Brand Browser on Landing View (fills empty canvas cleanly) */}
        {!showCompactHeader && brandsData && (
          <section
            aria-label="Browse by mobile brand"
            className="mt-5 rounded-2xl border border-neutral-200/90 bg-white/90 p-5 sm:p-6 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-neutral-600">
                  Browse Display Combos by Brand
                </h3>
              </div>
              <span className="text-xs font-medium text-neutral-500">
                Select any brand to view its universal display combos
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {brandsData.featured.map((b) => {
                const slug = toSeoSlug(b.brandName);
                const href = `/brand/${slug}`;
                return (
                  <a
                    key={b.brandName}
                    href={href}
                    onClick={(e) => {
                      e.preventDefault();
                      setSharedCombo(null);
                      setDirectModel(null);
                      setSelectedIndex(0);
                      onNavigate(href);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-neutral-900 hover:border-black hover:bg-black hover:text-white transition-colors"
                  >
                    <BrandSvg brand={b.brandName} size={16} />
                    <span>{b.brandName}</span>
                    <span className="font-mono text-[11px] opacity-60">{b.comboCount}</span>
                  </a>
                );
              })}
              {brandsData.otherCombinedCount > 0 && (
                <a
                  href="/brand/other-brands"
                  onClick={(e) => {
                    e.preventDefault();
                    setSharedCombo(null);
                    setDirectModel(null);
                    setSelectedIndex(0);
                    onNavigate('/brand/other-brands');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-neutral-900 hover:border-black hover:bg-black hover:text-white transition-colors"
                >
                  <BrandSvg brand="Other brands" size={16} />
                  <span>Other brands</span>
                  <span className="font-mono text-[11px] opacity-60">
                    {brandsData.other.length}
                  </span>
                </a>
              )}
            </div>
          </section>
        )}

        {/* Skeleton Loading State */}
        {!sharedCombo && !directModel && !error && (isActiveSearch || isSeoRoute) && loading && (
          <div className="mt-4">
            <ResultSkeleton />
          </div>
        )}

        {/* Shared Direct Combo Result (/combo/:slug) */}
        {sharedCombo && (
          <div className="mt-4">
            <ComboResultCard combo={sharedCombo} searchQuery={query} />
          </div>
        )}

        {/* Direct Model Result (/model/:slug) */}
        {directModel && !sharedCombo && (
          <div className="mt-4">
            <MobileMatchCard
              match={directModel}
              onSelectCombo={handleSelectCombo}
              searchQuery={directModel.modelName}
            />
          </div>
        )}

        {/* Error State */}
        {error && (
          <div className="mt-4 rounded-2xl border border-neutral-300 bg-white p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <AlertCircle className="w-5 h-5 text-black shrink-0" />
              <p className="text-sm font-semibold text-black">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isSeoRoute) onNavigate('/');
                else executeSearch(query, brand, true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-black text-white px-4 py-2 text-xs font-semibold hover:bg-neutral-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isSeoRoute ? 'Back to Search' : 'Retry'}
            </button>
          </div>
        )}

        {/* Empty / No Match State with Missing Model Request */}
        {!error && !loading && !sharedCombo && !directModel && isActiveSearch && data && totalMatches === 0 && (
          <div className="mt-6 flex-1 flex items-center justify-center">
            <div className="rounded-2xl border border-neutral-200 bg-white px-6 sm:px-8 py-8 text-center max-w-md w-full shadow-xs">
              <p className="text-base font-bold text-black">
                No matching universal combo found.
              </p>
              <p className="mt-1.5 text-sm text-neutral-600">
                Try a shorter model name or device code (e.g., SM-A125).
              </p>

              <div className="mt-5 pt-4 border-t border-neutral-200">
                {requestDone ? (
                  <p className="text-xs font-semibold text-black">
                    Request received. Our team will review and add compatible combo data if available.
                  </p>
                ) : !requestOpen ? (
                  <button
                    type="button"
                    onClick={() => setRequestOpen(true)}
                    className="inline-flex items-center justify-center rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-2 text-xs font-semibold text-black hover:border-black hover:bg-white transition-colors cursor-pointer"
                  >
                    Model missing? Request it
                  </button>
                ) : (
                  <form onSubmit={handleMissingSubmit} className="text-left space-y-2.5">
                    <div>
                      <label htmlFor="req-model" className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
                        Mobile Model Name
                      </label>
                      <input
                        id="req-model"
                        type="text"
                        value={requestModel}
                        onChange={(e) => setRequestModel(e.target.value)}
                        placeholder="e.g., Vivo Y28 5G"
                        maxLength={120}
                        className="w-full rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs font-medium text-black focus:border-black focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="req-notes" className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1">
                        Optional Details
                      </label>
                      <input
                        id="req-notes"
                        type="text"
                        value={requestNotes}
                        onChange={(e) => setRequestNotes(e.target.value)}
                        placeholder="Known combo code or device code (optional)"
                        maxLength={300}
                        className="w-full rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs font-medium text-black focus:border-black focus:bg-white focus:outline-none"
                      />
                    </div>
                    {requestError && (
                      <p role="alert" className="text-xs font-medium text-red-700">
                        {requestError}
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRequestOpen(false)}
                        className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-black cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={requestSubmitting}
                        className="rounded-lg bg-black px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                      >
                        {requestSubmitting ? 'Sending…' : 'Submit Request'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Single Result View with Unified Match Counter & Switcher */}
        {!error && !loading && !sharedCombo && !directModel && isActiveSearch && totalMatches > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            {brandRouteSlug && !query.trim() && data && (
              <section
                aria-label={`${brand !== 'all' ? brand : 'Brand'} universal display combo directory`}
                className="rounded-2xl border border-neutral-200/90 bg-white px-4 sm:px-6 py-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-black">
                      {brand !== 'all' ? brand : 'Brand'} Universal Display Combo List
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-sm text-neutral-600">
                      {data.totalCombos} universal display combos supporting {brand !== 'all' ? brand : 'selected'} mobile phone models.
                    </p>
                  </div>
                  <BrandSvg brand={brand !== 'all' ? brand : 'Other'} size={22} />
                </div>
                {activeView.kind === 'combo' && activeView.items.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {activeView.items.slice(0, 24).map((c, idx) => (
                      <a
                        key={c.id}
                        href={`/combo/${toSeoSlug(c.comboName)}-${c.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setSelectedIndex(idx);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          idx === safeIndex
                            ? 'border-black bg-black text-white font-semibold'
                            : 'border-neutral-200 bg-neutral-50 text-neutral-800 hover:border-black'
                        }`}
                      >
                        {c.comboName}{' '}
                        <span className="font-mono opacity-65">({c.totalCompatibleModels})</span>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span role="status" className="shrink-0 text-xs font-bold text-neutral-600">
                  {totalMatches} {activeView.kind === 'mobile' ? 'models' : 'combos'}
                </span>

                {totalMatches > 1 && (
                  <div
                    aria-label="Matching results"
                    className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 py-0.5"
                  >
                    {activeView.kind === 'mobile'
                      ? activeView.items.slice(0, 12).map((m, idx) => (
                          <button
                            key={m.mobileModelId}
                            type="button"
                            onClick={() => setSelectedIndex(idx)}
                            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                              idx === safeIndex
                                ? 'border-black bg-black text-white font-semibold'
                                : 'border-neutral-300 bg-white text-neutral-800 hover:border-black'
                            }`}
                          >
                            {m.modelName}
                          </button>
                        ))
                      : activeView.items.slice(0, 12).map((c, idx) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedIndex(idx)}
                            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                              idx === safeIndex
                                ? 'border-black bg-black text-white font-semibold'
                                : 'border-neutral-300 bg-white text-neutral-800 hover:border-black'
                            }`}
                          >
                            {c.comboName}
                          </button>
                        ))}
                  </div>
                )}
              </div>

              {totalMatches > 1 && (
                <div className="inline-flex items-center gap-1 shrink-0">
                  <span className="font-mono text-xs text-neutral-600 mr-1">
                    {safeIndex + 1}/{totalMatches}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                    disabled={safeIndex === 0}
                    aria-label="Previous result"
                    className="rounded-lg border border-neutral-300 bg-white p-1.5 hover:border-black disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIndex((i) => Math.min(totalMatches - 1, i + 1))}
                    disabled={safeIndex >= totalMatches - 1}
                    aria-label="Next result"
                    className="rounded-lg border border-neutral-300 bg-white p-1.5 hover:border-black disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="min-w-0">
              {activeMobile && (
                <MobileMatchCard
                  key={activeMobile.mobileModelId}
                  match={activeMobile}
                  onSelectCombo={handleSelectCombo}
                  searchQuery={query}
                />
              )}
              {activeCombo && (
                <ComboResultCard key={activeCombo.id} combo={activeCombo} searchQuery={query} />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Ultra-Compact Footer (Admin completely hidden from public UI) */}
      <footer className="shrink-0 border-t border-neutral-200 bg-white/95 py-2.5 px-4 sm:px-8 lg:px-10 text-[11px] text-neutral-600">
        <div className="w-full max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-neutral-800">UNIVERSAL COMBO FINDER</span>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => onNavigate('/about')} className="hover:text-black cursor-pointer">
              About
            </button>
            <button type="button" onClick={() => onNavigate('/terms')} className="hover:text-black cursor-pointer">
              Terms &amp; Conditions
            </button>
            <button type="button" onClick={() => onNavigate('/privacy')} className="hover:text-black cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('/disclaimer')} className="hover:text-black cursor-pointer">
              Disclaimer
            </button>
          </nav>
        </div>
      </footer>

      {quickToast && (
        <div className="fixed bottom-16 sm:bottom-12 right-4 sm:right-8 z-50 rounded-xl bg-black text-white px-4 py-2 text-xs font-semibold shadow-lg">
          {quickToast}
        </div>
      )}
    </div>
  );
}
