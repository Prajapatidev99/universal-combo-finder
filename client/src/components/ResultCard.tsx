import { useMemo, useState } from 'react';
import { Check, Copy, LayoutGrid, List, MessageCircle, Search, Share2, X } from 'lucide-react';
import { toSeoSlug } from '../lib/api';
import { BrandSvg } from './BrandSvg';
import type { ComboResult, CompatibleModelItem, MobileToComboMatch } from '../lib/types';

function useCopyState() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  return { copiedKey, copy };
}

function buildCanonicalComboUrl(comboName: string, comboId: number): string {
  return `${window.location.origin}/combo/${toSeoSlug(comboName)}-${comboId}`;
}

function buildCanonicalModelUrl(modelName: string, modelId: number): string {
  return `${window.location.origin}/model/${toSeoSlug(modelName)}-${modelId}`;
}

function buildWhatsAppUrl(comboName: string, models: CompatibleModelItem[], url: string): string {
  const preview = models.slice(0, 8).map((m) => `${m.brandName} ${m.modelName}`);
  const extra = models.length > preview.length ? `\n+ ${models.length - preview.length} more` : '';
  const message = [
    `*Universal Display Combo:* ${comboName}`,
    preview.length > 0 ? `*Compatible Models (${models.length}):*\n${preview.join(', ')}${extra}` : '',
    url,
  ]
    .filter(Boolean)
    .join('\n\n');
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** Extract concise factual fitment badges strictly from existing DB description/title text. */
function extractFitmentTags(comboName: string, description: string): string[] {
  const text = `${comboName} ${description || ''}`;
  const rules: Array<{ label: string; pattern: RegExp }> = [
    { label: 'With Frame', pattern: /\bwith[\s-]+frame\b/i },
    { label: 'Without Frame', pattern: /\bwithout[\s-]+frame\b|\bw\/o[\s-]+frame\b/i },
    { label: 'Single Flex', pattern: /\bsingle[\s-]+flex\b/i },
    { label: 'Double Flex', pattern: /\bdouble[\s-]+flex\b|\bdual[\s-]+flex\b/i },
    { label: 'Open Pore', pattern: /\bopen[\s-]+pore\b/i },
    { label: 'Original Size', pattern: /\boriginal[\s-]+size\b|\bog[\s-]+size\b/i },
    { label: 'Big Hole', pattern: /\bbig[\s-]+hole\b/i },
    { label: 'Small Hole', pattern: /\bsmall[\s-]+hole\b/i },
    { label: 'AMOLED', pattern: /\bamoled\b/i },
  ];
  const tags: string[] = [];
  for (const rule of rules) {
    if (rule.pattern.test(text)) {
      tags.push(rule.label);
    }
  }
  return tags.slice(0, 4);
}

async function shareCombo(title: string, text: string, url: string, onFallbackCopy: () => void) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch {
      // Fall back to copying link
    }
  }
  onFallbackCopy();
}

function ModelTileGrid({
  models,
  copiedKey,
  onCopy,
  highlightModelId,
  searchQuery,
}: {
  models: CompatibleModelItem[];
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
  highlightModelId?: number;
  searchQuery?: string;
}) {
  const [localFilter, setLocalFilter] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const filteredModels = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.modelName.toLowerCase().includes(q) ||
        m.brandName.toLowerCase().includes(q) ||
        m.modelNumber.toLowerCase().includes(q),
    );
  }, [models, localFilter]);

  if (models.length === 0) {
    return (
      <p className="text-sm text-neutral-600 py-8 text-center">
        No compatible models available.
      </p>
    );
  }

  const normalizedQuery = (searchQuery || '').trim().toLowerCase();

  return (
    <div className="space-y-3">
      {/* Sub-header with inline filter for combos with 12+ models */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-600">
          Compatible Mobile Models ({filteredModels.length}
          {localFilter ? ` of ${models.length}` : ''})
        </h3>

        <div className="flex items-center gap-2 sm:gap-3">
          {models.length >= 12 && (
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder="Filter models..."
                aria-label="Filter compatible models"
                className="w-36 sm:w-52 rounded-lg border border-neutral-300 bg-neutral-50 pl-7 pr-7 py-1 text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:border-black focus:bg-white focus:outline-none"
              />
              {localFilter && (
                <button
                  type="button"
                  onClick={() => setLocalFilter('')}
                  aria-label="Clear model filter"
                  className="absolute right-2 text-neutral-400 hover:text-black cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <div className="inline-flex rounded-lg border border-neutral-300 bg-neutral-50 p-0.5" role="group" aria-label="View layout">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              title="Grid view"
              className={`rounded-md p-1 transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              title="List view"
              className={`rounded-md p-1 transition-colors cursor-pointer ${
                viewMode === 'list' ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {filteredModels.length === 0 ? (
        <p className="text-sm text-neutral-500 py-6 text-center border border-dashed border-neutral-300 rounded-xl">
          No compatible models match “{localFilter}”.
        </p>
      ) : viewMode === 'list' ? (
        <div className="rounded-xl border border-neutral-200 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                <th className="py-2 px-3 w-12">No.</th>
                <th className="py-2 px-3 w-28 sm:w-36">Brand</th>
                <th className="py-2 px-3">Mobile Model</th>
                <th className="py-2 px-3 w-16 text-right">Copy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {filteredModels.map((m, idx) => {
                const k = `m:${m.compatibilityId}:${m.mobileModelId}`;
                const isCopied = copiedKey === k;
                const isPrimaryMatch =
                  (highlightModelId !== undefined && m.mobileModelId === highlightModelId) ||
                  (normalizedQuery.length >= 2 &&
                    (m.modelName.toLowerCase() === normalizedQuery ||
                      m.modelNumber.toLowerCase() === normalizedQuery));
                return (
                  <tr
                    key={`${m.compatibilityId}-${m.mobileModelId}-${idx}`}
                    className={isPrimaryMatch ? 'bg-neutral-100' : 'hover:bg-neutral-50'}
                  >
                    <td className="py-2 px-3 font-mono text-xs text-neutral-500">{idx + 1}</td>
                    <td className="py-2 px-3 font-semibold text-neutral-700 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <BrandSvg brand={m.brandName} size={13} className="text-neutral-500" />
                        {m.brandName}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-semibold text-neutral-950">
                      {m.modelName}
                      {isPrimaryMatch && (
                        <span className="ml-2 rounded bg-black px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                          Match
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onCopy(k, m.modelName)}
                        className="inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white p-1.5 hover:border-black cursor-pointer"
                        title={`Copy ${m.modelName}`}
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
          {filteredModels.map((m, idx) => {
            const k = `m:${m.compatibilityId}:${m.mobileModelId}`;
            const isCopied = copiedKey === k;
            const isPrimaryMatch =
              (highlightModelId !== undefined && m.mobileModelId === highlightModelId) ||
              (normalizedQuery.length >= 2 &&
                (m.modelName.toLowerCase() === normalizedQuery ||
                  m.modelNumber.toLowerCase() === normalizedQuery));

            return (
              <button
                key={`${m.compatibilityId}-${m.mobileModelId}-${idx}`}
                type="button"
                onClick={() => onCopy(k, m.modelName)}
                title={`Click to copy ${m.modelName}`}
                className={`group text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer flex items-start justify-between gap-2 min-w-0 ${
                  isCopied
                    ? 'border-black bg-black text-white shadow-xs'
                    : isPrimaryMatch
                      ? 'border-black bg-neutral-100 ring-1 ring-black/15 hover:bg-white'
                      : 'border-neutral-200 bg-neutral-50/70 hover:border-black hover:bg-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono text-[10px] ${
                        isCopied ? 'text-neutral-300' : 'text-neutral-500'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <BrandSvg
                      brand={m.brandName}
                      size={11}
                      className={isCopied ? 'text-neutral-300' : 'text-neutral-500'}
                    />
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider truncate ${
                        isCopied ? 'text-neutral-300' : 'text-neutral-600'
                      }`}
                    >
                      {m.brandName}
                    </span>
                    {isPrimaryMatch && !isCopied && (
                      <span className="rounded bg-black px-1 py-0 text-[9px] font-bold uppercase tracking-wider text-white">
                        Match
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-0.5 text-xs sm:text-sm font-semibold truncate ${
                      isCopied ? 'text-white' : 'text-neutral-950'
                    }`}
                    title={`${m.brandName} ${m.modelName}${m.modelNumber ? ` (${m.modelNumber})` : ''}`}
                  >
                    {m.modelName}
                  </div>
                </div>

                <span className="shrink-0 pt-0.5">
                  {isCopied ? (
                    <Check className="w-3.5 h-3.5 text-white" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-neutral-400 group-hover:text-black transition-colors" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MobileStickyBar({
  comboName,
  totalModels,
  copiedCombo,
  copiedList,
  whatsappUrl,
  onCopyCombo,
  onCopyList,
}: {
  comboName: string;
  totalModels: number;
  copiedCombo: boolean;
  copiedList: boolean;
  whatsappUrl: string;
  onCopyCombo: () => void;
  onCopyList: () => void;
}) {
  return (
    <div className="sm:hidden sticky bottom-0 z-20 border-t border-neutral-200 bg-white/95 backdrop-blur-xs px-3 py-2.5 grid grid-cols-[1fr_1fr_auto] gap-2">
      <button
        type="button"
        onClick={onCopyCombo}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-black text-white px-3 py-2.5 text-xs font-bold cursor-pointer"
        title={`Copy ${comboName}`}
      >
        {copiedCombo ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copiedCombo ? 'Combo Copied' : 'Copy Combo'}
      </button>
      <button
        type="button"
        onClick={onCopyList}
        disabled={totalModels === 0}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black bg-white text-black px-3 py-2.5 text-xs font-bold disabled:opacity-40 cursor-pointer"
      >
        {copiedList ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copiedList ? 'List Copied' : `Copy All (${totalModels})`}
      </button>
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on WhatsApp"
        title="Share on WhatsApp"
        className="inline-flex items-center justify-center rounded-xl border border-neutral-300 bg-neutral-50 text-black px-3 py-2.5 hover:border-black"
      >
        <MessageCircle className="w-4 h-4" />
      </a>
    </div>
  );
}

/** MODE A: Static Single-Screen Mobile -> Universal Combo Card */
export function MobileMatchCard({
  match,
  onSelectCombo,
  searchQuery,
}: {
  match: MobileToComboMatch;
  onSelectCombo?: (comboCode: string) => void;
  searchQuery?: string;
}) {
  const { copiedKey, copy } = useCopyState();
  const [selectedComboIdx, setSelectedComboIdx] = useState(0);

  const safeIdx = selectedComboIdx < match.combos.length ? selectedComboIdx : 0;
  const activeCombo = match.combos[safeIdx];

  if (!activeCombo) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-center text-sm text-neutral-600">
        No matching universal combo found.
      </div>
    );
  }

  const allModels: CompatibleModelItem[] = [
    {
      compatibilityId: 0,
      mobileModelId: match.mobileModelId,
      brandName: match.brandName,
      modelName: match.modelName,
      modelNumber: match.modelNumber,
      aliases: match.aliases,
      verificationStatus: activeCombo.verificationStatus,
      source: '',
    },
    ...activeCombo.otherCompatibleModels,
  ];

  const fullListText = [
    `Universal Combo: ${activeCombo.comboName}`,
    ...allModels.map((m, i) => `${i + 1}. ${m.brandName} ${m.modelName}`),
  ].join('\n');
  const canonicalUrl = buildCanonicalModelUrl(match.modelName, match.mobileModelId);
  const whatsappUrl = buildWhatsAppUrl(activeCombo.comboName, allModels, canonicalUrl);
  const fitmentTags = extractFitmentTags(activeCombo.comboName, activeCombo.description);

  return (
    <article className="rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_10px_28px_-14px_rgba(0,0,0,0.12)] overflow-hidden flex flex-col">
      {/* Dark High-Contrast Result Header */}
      <div className="bg-gradient-to-br from-neutral-950 via-neutral-900 to-black text-white px-4 sm:px-6 py-4 shrink-0 border-b border-neutral-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-neutral-300 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white">
                <BrandSvg brand={match.brandName} size={13} />
                {match.brandName}
              </span>
              <span className="font-semibold text-white">{match.modelName}</span>
              <span className="text-neutral-400">→ Universal Display Combo</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectCombo?.(activeCombo.comboCode)}
              className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white hover:underline text-left break-words cursor-pointer"
            >
              {activeCombo.comboName}
            </button>
            {fitmentTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {fitmentTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-neutral-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copy(`combo:${activeCombo.id}`, activeCombo.comboName)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white text-black px-4 py-2.5 text-xs font-bold hover:bg-neutral-200 transition-colors cursor-pointer"
            >
              {copiedKey === `combo:${activeCombo.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Combo
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => copy(`list:${activeCombo.id}`, fullListText)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-white px-4 py-2.5 text-xs font-semibold hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              {copiedKey === `list:${activeCombo.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied List
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy All ({activeCombo.totalCompatibleModels})
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-100 px-3.5 py-2.5 text-xs font-semibold hover:bg-neutral-800 transition-colors"
              title="Share compatibility list on WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>

            <button
              type="button"
              onClick={() =>
                shareCombo(
                  `${activeCombo.comboName} Universal Combo`,
                  `${match.modelName} → ${activeCombo.comboName} (${activeCombo.totalCompatibleModels} compatible models)`,
                  canonicalUrl,
                  () => copy(`share:${activeCombo.id}`, canonicalUrl),
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-200 px-3 py-2.5 text-xs font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Copy link / Share"
            >
              {copiedKey === `share:${activeCombo.id}` ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {match.combos.length > 1 && (
          <div className="mt-3 pt-3 border-t border-neutral-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-medium text-neutral-400 shrink-0">
              Other matching combos:
            </span>
            {match.combos.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedComboIdx(idx)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  idx === safeIdx
                    ? 'bg-white text-black'
                    : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                }`}
              >
                {c.comboName}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compatible Models Grid */}
      <div className="p-4 sm:p-5">
        <ModelTileGrid
          models={allModels}
          copiedKey={copiedKey}
          onCopy={copy}
          highlightModelId={match.mobileModelId}
          searchQuery={searchQuery}
        />
      </div>

      <MobileStickyBar
        comboName={activeCombo.comboName}
        totalModels={activeCombo.totalCompatibleModels}
        copiedCombo={copiedKey === `combo:${activeCombo.id}`}
        copiedList={copiedKey === `list:${activeCombo.id}`}
        whatsappUrl={whatsappUrl}
        onCopyCombo={() => copy(`combo:${activeCombo.id}`, activeCombo.comboName)}
        onCopyList={() => copy(`list:${activeCombo.id}`, fullListText)}
      />
    </article>
  );
}

/** MODE B: Static Single-Screen Universal Combo -> Compatible Models Card */
export function ComboResultCard({
  combo,
  searchQuery,
}: {
  combo: ComboResult;
  searchQuery?: string;
}) {
  const { copiedKey, copy } = useCopyState();

  const fullListText = [
    `Universal Combo: ${combo.comboName}`,
    ...combo.compatibleModels.map((m, i) => `${i + 1}. ${m.brandName} ${m.modelName}`),
  ].join('\n');
  const canonicalUrl = buildCanonicalComboUrl(combo.comboName, combo.id);
  const whatsappUrl = buildWhatsAppUrl(combo.comboName, combo.compatibleModels, canonicalUrl);
  const fitmentTags = extractFitmentTags(combo.comboName, combo.description);

  return (
    <article className="rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_10px_28px_-14px_rgba(0,0,0,0.12)] overflow-hidden flex flex-col">
      {/* Dark High-Contrast Result Header */}
      <div className="bg-gradient-to-br from-neutral-950 via-neutral-900 to-black text-white px-4 sm:px-6 py-4 shrink-0 border-b border-neutral-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-neutral-300">
              Universal Display Combo · {combo.totalCompatibleModels} Compatible{' '}
              {combo.totalCompatibleModels === 1 ? 'Model' : 'Models'}
            </div>
            <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white break-words">
              {combo.comboName}
            </h2>
            {fitmentTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {fitmentTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-neutral-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copy(`cname:${combo.id}`, combo.comboName)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white text-black px-4 py-2.5 text-xs font-bold hover:bg-neutral-200 transition-colors cursor-pointer"
            >
              {copiedKey === `cname:${combo.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Combo
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => copy(`clist:${combo.id}`, fullListText)}
              disabled={combo.compatibleModels.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-white px-4 py-2.5 text-xs font-semibold hover:bg-neutral-800 transition-colors disabled:opacity-40 cursor-pointer"
            >
              {copiedKey === `clist:${combo.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied List
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy All ({combo.totalCompatibleModels})
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-100 px-3.5 py-2.5 text-xs font-semibold hover:bg-neutral-800 transition-colors"
              title="Share compatibility list on WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>

            <button
              type="button"
              onClick={() =>
                shareCombo(
                  `${combo.comboName} Universal Combo`,
                  `${combo.comboName} (${combo.totalCompatibleModels} compatible models)`,
                  canonicalUrl,
                  () => copy(`cshare:${combo.id}`, canonicalUrl),
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-200 px-3 py-2.5 text-xs font-medium hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Copy link / Share"
            >
              {copiedKey === `cshare:${combo.id}` ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Compatible Models Grid */}
      <div className="p-4 sm:p-5">
        <ModelTileGrid
          models={combo.compatibleModels}
          copiedKey={copiedKey}
          onCopy={copy}
          searchQuery={searchQuery}
        />
      </div>

      <MobileStickyBar
        comboName={combo.comboName}
        totalModels={combo.totalCompatibleModels}
        copiedCombo={copiedKey === `cname:${combo.id}`}
        copiedList={copiedKey === `clist:${combo.id}`}
        whatsappUrl={whatsappUrl}
        onCopyCombo={() => copy(`cname:${combo.id}`, combo.comboName)}
        onCopyList={() => copy(`clist:${combo.id}`, fullListText)}
      />
    </article>
  );
}
