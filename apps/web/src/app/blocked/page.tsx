import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";

export default function BlockedPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="max-w-md text-center">
        <BrandLogo className="mx-auto h-10" />
        <h1 className="mt-6 font-display text-3xl text-text-hi">
          Play not available here
        </h1>
        <p className="mt-3 text-text-mid">{brand.copy.errors.geoBlocked}</p>
        <p className="mt-6 text-xs text-text-lo">
          If you believe this is wrong, please contact{" "}
          <a className="underline" href={`mailto:${brand.config.support.email}`}>
            {brand.config.support.email}
          </a>
          .
        </p>
        <p className="mt-2 text-xs text-text-lo">{brand.config.licenseFooter}</p>
      </div>
    </div>
  );
}
