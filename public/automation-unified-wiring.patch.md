# Automation unified — index.html wiring (apply on founder merge)
Label: SIM/local. Blocker 2026-11-27: EDQUOT (os error 122) rewriting public/index.html — retries failed identically.
ONLY index.html change needed, next to Workflow Gallery tags (~61101/61106):
+<link rel="stylesheet" href="/automation-unified.css">
+<script defer src="/automation-unified.js"></script>
Until applied, proven via public/automation-unified.html + node tests 10/10 (2026-11-27).
automation-unified.js self-mounts into #automationView; reuses SHADDAI_WF.catalog, wcSwivel, showView, deliverToInbox, SHADDAI_FORGE_SKILLS.
