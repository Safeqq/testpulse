ALTER TABLE "crowd_reports" ALTER COLUMN "hide_from_known_issues" SET DEFAULT true;
--> statement-breakpoint
-- Laporan crowd hanya untuk tim dan pelapornya (ADR 0009): laporan lama tampil publik karena bawaannya dulu begitu,
-- bukan karena tim memilihnya, jadi semuanya disembunyikan. Tim bisa menampilkannya lagi satu per satu.
UPDATE "crowd_reports" SET "hide_from_known_issues" = true WHERE NOT "hide_from_known_issues";
