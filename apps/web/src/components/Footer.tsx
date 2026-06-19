import Link from "next/link";
import { brand } from "@gametime/branding";
import { getConfig } from "@/lib/config";

export async function Footer() {
  const cfg = await getConfig();
  const rg = cfg.rg;
  return (
    <footer className="mt-auto border-t border-surface-3 bg-surface-1 py-8">
      <div className="mx-auto max-w-7xl px-4 text-sm text-text-lo">
        <div className="grid gap-8 md:grid-cols-4">
          <div>
            <div className="mb-2 font-display text-text-hi">{cfg.siteName}</div>
            <p>{cfg.tagline}</p>
          </div>
          <div>
            <div className="mb-2 font-medium text-text-mid">Play</div>
            <ul className="space-y-1">
              {brand.games.filter((g) => cfg.gameEnabled[g.id] ?? g.enabled).map((g) => (
                <li key={g.id}>
                  <Link href={`/play/${g.id}`} className="hover:text-text-hi">{g.label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="mb-2 font-medium text-text-mid">Legal</div>
            <ul className="space-y-1">
              <li><Link href="/legal/terms" className="hover:text-text-hi">Terms</Link></li>
              <li><Link href="/legal/privacy" className="hover:text-text-hi">Privacy</Link></li>
              <li><Link href="/legal/responsible" className="hover:text-text-hi">Responsible Play</Link></li>
              <li><Link href="/legal/aml" className="hover:text-text-hi">AML / KYC</Link></li>
            </ul>
          </div>
          <div>
            <div className="mb-2 font-medium text-text-mid">Support</div>
            <ul className="space-y-1">
              <li><a href={`mailto:${cfg.supportEmail}`} className="hover:text-text-hi">{cfg.supportEmail}</a></li>
              <li>{cfg.supportHours}</li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-surface-3 pt-6 text-xs">
          <div>
            {rg.minAge}+ play only.{" "}
            <a href={rg.helplineUrl} target="_blank" rel="noopener" className="underline hover:text-text-hi">
              {rg.helplineLabel}
            </a>{" "}
            — {rg.helplinePhone}
          </div>
          <div>{cfg.licenseFooter}</div>
          <div>© {new Date().getFullYear()} {cfg.legalName}. All rights reserved.</div>
        </div>
      </div>
    </footer>
  );
}
