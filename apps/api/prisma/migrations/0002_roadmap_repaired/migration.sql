-- true when the first model answer failed validation and the repair call fixed it
ALTER TABLE "roadmaps" ADD COLUMN "repaired" BOOLEAN NOT NULL DEFAULT false;
