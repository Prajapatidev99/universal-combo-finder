import { ArrowLeft } from 'lucide-react';
import { ComboLogo } from './ComboLogo';

export type LegalRoute = 'terms' | 'privacy' | 'disclaimer' | 'about';

export function LegalPage({
  page,
  onNavigate,
}: {
  page: LegalRoute;
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-950 flex flex-col">
      <header className="border-b border-neutral-200 bg-white">
        <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2.5 text-left cursor-pointer"
          >
            <ComboLogo size={32} />
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-black">
              UNIVERSAL COMBO FINDER
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold hover:border-black transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Search
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 sm:p-10 shadow-xs space-y-6">
          {page === 'terms' && (
            <>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black">
                  Terms &amp; Conditions
                </h1>
                <p className="mt-1 text-xs text-neutral-500">
                  Last updated: December 2026
                </p>
              </div>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">1. Reference Information Only</h2>
                <p>
                  UNIVERSAL COMBO FINDER provides display combo compatibility references for mobile repair technicians and parts buyers. Hardware revisions, flex cable orientations, and IC versions can vary by region and manufacturing batch.
                </p>
              </section>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">2. Physical Testing Responsibility</h2>
                <p>
                  Before permanently gluing or sealing any replacement display assembly, you must physically test connector fitment, backlight polarity, touch response, and brightness on the target device motherboard.
                </p>
              </section>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">3. Scope &amp; Trademarks</h2>
                <p>
                  This tool indexes universal mobile display combos only. Brand and model names (Samsung, Vivo, Oppo, Realme, Redmi, Xiaomi, Poco, iQOO, OnePlus, Motorola, Nokia, Infinix, Tecno, Itel, Lava, Apple, etc.) are used solely for device identification and belong to their respective owners.
                </p>
              </section>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">4. Limitation of Liability</h2>
                <p>
                  We are not liable for hardware damage, display breakage, data loss, or financial loss resulting from installing parts without independent technician verification.
                </p>
              </section>
            </>
          )}

          {page === 'privacy' && (
            <>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black">
                  Privacy Policy
                </h1>
                <p className="mt-1 text-xs text-neutral-500">
                  Last updated: December 2026
                </p>
              </div>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">1. No Personal Data Collection</h2>
                <p>
                  Public searches on UNIVERSAL COMBO FINDER do not require registration, login, cookies, or personal tracking. We do not collect names, email addresses, phone numbers, or user profiles from search visitors.
                </p>
              </section>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">2. Local Browser Storage</h2>
                <p>
                  In-memory search caching and URL query parameters stay within your session so you can share direct combo links. Administrator sessions store a temporary signed token in session storage only when signed into the Admin Dashboard.
                </p>
              </section>
              <section className="space-y-2 text-sm text-neutral-700 leading-relaxed">
                <h2 className="text-base font-bold text-black">3. Security &amp; Rate Limiting</h2>
                <p>
                  Standard server request rate limiting may inspect IP addresses transiently in memory solely to protect the service from automated abuse. No third-party advertising trackers are used.
                </p>
              </section>
            </>
          )}

          {page === 'disclaimer' && (
            <>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black">
                  Technician Safety Disclaimer
                </h1>
                <p className="mt-1 text-xs text-neutral-500">
                  Important Hardware Verification Notice
                </p>
              </div>
              <section className="space-y-3 text-sm text-neutral-700 leading-relaxed">
                <p>
                  Universal display combos often share LCD panels across multiple smartphone releases, but manufacturers occasionally alter:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>Display connector pin count or FPC flex ribbon length</li>
                  <li>Camera punch-hole or notch alignment (`Open Pore` vs framed variations)</li>
                  <li>4G vs 5G or India vs Global hardware board revisions</li>
                  <li>IC backlight voltage and touch controller firmware</li>
                </ul>
                <p>
                  Always disconnect the battery flex before plugging in a new combo and perform a full dry test (display, touch multi-point, brightness slider, proximity sensor window) prior to final assembly.
                </p>
              </section>
            </>
          )}

          {page === 'about' && (
            <>
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black">
                  About UNIVERSAL COMBO FINDER
                </h1>
                <p className="mt-1 text-xs text-neutral-500">
                  Dedicated Universal Display Combo Compatibility Database
                </p>
              </div>
              <section className="space-y-3 text-sm text-neutral-700 leading-relaxed">
                <p>
                  UNIVERSAL COMBO FINDER is built for mobile repair shops, wholesale display distributors, and technicians who need an instant, clutter-free answer when checking which universal display folder fits a device.
                </p>
                <p>
                  Every record in the database is dedicated strictly to universal mobile display combos — never diluted with tempered glass, OCA sheets, batteries, frames, or charging boards.
                </p>
              </section>
            </>
          )}

          <div className="pt-6 border-t border-neutral-200 flex flex-wrap gap-4 text-xs font-medium text-neutral-500">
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
          </div>
        </div>
      </main>
    </div>
  );
}
