# Files Block — Troubleshooting

## "No text extracted" for a PDF

**Cause 1 — Image-based PDF:** The PDF was created by scanning a physical document. It contains pictures of text, not actual text. Standard PDF parsers cannot read these.

**Fix:** Use a tool like Adobe Acrobat (OCR feature) or a free online OCR service to convert the scanned PDF to a searchable one, then re-upload.

**Cause 2 — Encrypted/protected PDF:** The file has a password or DRM protection.

**Fix:** Remove the password protection before uploading (most PDF readers can do this if you know the password: File → Print → Save as PDF).

---

## File uploads but Second Brain doesn't know about it

**Cause:** The file was saved to `data/files/` but hasn't been indexed into embeddings yet. Indexing runs in the background — it can take a few minutes for large files.

**Fix:** Wait 1–2 minutes — indexing runs automatically in the background after every upload. Then ask Second Brain again. If it still doesn't appear, restart AEON (LAUNCH.bat) to force a full re-index on boot.

---

## File shows in the list but "View" returns empty content

**Cause:** The file type is binary (image, video, zip) and has no extractable text. Only PDFs, `.txt`, `.md`, and `.csv` files produce readable content.

**Fix:** This is expected for binary files. The file is stored safely — it just can't be read as text.

---

## Upload fails with "file too large"

**Cause:** Files over the server's size limit (default 50MB) are rejected.

**Fix:** For large documents, split them into sections before uploading, or compress the file. For very large PDFs, consider extracting the relevant pages first.

---

## Deleted a file but it still shows in search results

**Cause:** The embeddings index still has the old file's content. The index isn't updated instantly on delete.

**Fix:** Restart AEON (LAUNCH.bat) — the indexer re-scans `data/files/` on boot and removes entries for deleted files.
