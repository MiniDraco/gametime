import { brand } from "@gametime/branding";

export function BrandLogo({
  variant = "full",
  className,
}: {
  variant?: "full" | "mark";
  className?: string;
}) {
  const file = variant === "mark" ? "logo-mark.svg" : "logo.svg";
  return (
    <img
      src={`/branding/assets/${file}`}
      alt={brand.config.siteName}
      className={className}
    />
  );
}
