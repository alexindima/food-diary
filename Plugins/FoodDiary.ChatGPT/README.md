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

## Diary pilot

Set `RecipePlugin__EnableDiaryTools=true` on a FoodDiary test instance and grant the pilot client the
`diary:meals:create`, `diary:hydration:create`, `diary:summary:read`, `diary:entries:read`,
`diary:meals:update`, and `diary:hydration:update` scopes. The public package
requests product, recipe, and shopping permissions. Use a synthetic account for the diary pilot.
Enable health tracking in the account's privacy settings. Estimates also require AI processing consent.

- Send the timestamp with a UTC offset for meal and water writes. Create a UUID for each distinct entry and reuse it with identical details when retrying.
- Use saved FoodDiary products with amounts in their own units, or saved recipes with amounts in servings. For an unknown food, confirm the consumed amount and approximate nutrition for that amount with the user before sending the estimate. Send each line once.
- Use `list_diary_entries` to read a local date, or omit the date for today. Follow `moreMeals` or `moreWater` for additional pages. Describe matching entries in the account's local time and ask which one the user meant if several match.
- Use `correct_water` or `correct_meal` only when the user asks to edit an entry. Pass the ID and current values from the diary. For a meal portion, pass the item ID, its original and new amounts in the listed unit, and whether the item is an estimate. FoodDiary scales an estimate for the same food and preserves manually entered meal totals. If a correction conflicts, reread the entry and check the changed values with the user before retrying.
- Request a daily summary with a date in the FoodDiary account's calendar. If the user asks for a meal idea, use their pantry ingredients and the returned calorie goal when present. Label portions and nutrition as estimates. Save food or a recipe only on request.
