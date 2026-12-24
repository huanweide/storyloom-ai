-- Add autoOutfitImage (default true) for custom garments & outfit auto-drawing
ALTER TABLE "AppSettings" ADD COLUMN "autoOutfitImage" BOOLEAN NOT NULL DEFAULT true;
