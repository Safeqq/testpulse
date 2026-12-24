import { cn } from "@/lib/utils";

/**
 * Latar halaman: cahaya aksen dari atas dan kisi halus yang memudar ke bawah. Murni dekorasi, tidak menerima pointer.
 * `data-backdrop`: disembunyikan sesaat oleh pemeriksa aksesibilitas E2E, karena axe melewati teks di atas gradien.
 */
export function Backdrop({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-backdrop=""
      className={cn("pointer-events-none absolute inset-x-0 top-0 -z-10 h-[44rem] overflow-hidden", className)}
    >
      <div className="absolute inset-0 bg-[radial-gradient(60rem_28rem_at_72%_-8rem,color-mix(in_oklab,var(--primary)_13%,transparent),transparent_70%)]" />
      <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,#000,transparent_85%)] bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:4rem_4rem] bg-[position:center_top] opacity-45" />
    </div>
  );
}
