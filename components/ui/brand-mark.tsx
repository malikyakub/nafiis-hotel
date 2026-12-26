import Image from "next/image";
import { cn } from "@/lib/cn";

const SIZES = { sm: 40, md: 52, lg: 68 };
export function BrandMark({ size = "md", tone = "color", className }: {
  size?: keyof typeof SIZES; tone?: "color" | "reversed"; className?: string;
}) {
  return <span className={cn("inline-flex items-center gap-2", tone === "reversed" ? "text-white" : "text-foreground", className)}>
    <Image src="/wardheere-logo.jpeg" width={SIZES[size]} height={SIZES[size]} alt="" className="rounded-full" />
    <span className="font-display leading-tight">Hotel<br />Wardheere</span>
  </span>;
}
export function BrandSymbol({ size = 40, className }: { size?: number; tone?: "badge" | "bare"; className?: string }) {
  return <Image src="/wardheere-logo.jpeg" width={size} height={size} alt="Hotel Wardheere" className={cn("block shrink-0 rounded-full", className)} />;
}
