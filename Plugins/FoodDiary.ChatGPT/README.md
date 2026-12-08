# FoodDiary for ChatGPT

Edit the public plugin package in `package/`. It was imported from the approved
0.1.4 release export. `plugin.json` holds the package version, listing, and review
cases. `mcp.json` holds the public MCP URL and OAuth client configuration.
The skill and icon are in `skills/` and `assets/` inside the package.

From the repository root, build the upload ZIP with PowerShell 7.

```powershell
pwsh -NoProfile -File Plugins/FoodDiary.ChatGPT/Build-Package.ps1
```

The command writes `.artifacts/plugin-packages/fooddiary-chatgpt-main-<version>.zip`.
Use `-OutputDirectory` to choose another directory. The archive contains the
manifests, skills, and assets from `package/`.

The primary-domain package has a separate identity in the OpenAI Portal.
Upload its first release as a new plugin. Later releases increment the version
in `package/plugin.json` and update that Portal entry. Reviewer sign-in details
and App bindings are managed in the Portal. Keep those out of the upload and repository.

The backend implements the MCP tools. See the
[FoodDiary ChatGPT integration runbook](../../docs/backend/BACKEND_RUNBOOKS.md#fooddiary-chatgpt-integration)
for production routing, discovery, and OAuth settings. Verify the OpenAI scans
and OAuth connection against the intended release before publishing.
