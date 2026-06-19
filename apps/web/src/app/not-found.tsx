import Link from "next/link";
import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="max-w-md text-center">
        <BrandLogo className="mx-auto h-10" />
        <h1 className="mt-6 font-display text-5xl text-text-hi">404</h1>
        <p className="mt-2 text-text-mid">That page isn't here.</p>
        <Link
          href="/lobby"
          className="mt-6 inline-block rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400"
        >
          Back to lobby
        </Link>
        <p className="mt-6 text-xs text-text-lo">{brand.config.licenseFooter}</p>
      </div>
    </div>
  );
}
