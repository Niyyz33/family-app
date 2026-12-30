# Family HQ
A small home screen app: dinner, shopping, cars, calendar, house info, notifications.
- `core.js` rules (tested by `tests/core.test.js`), `app.js` screens, `sw.js` offline + notifications
- `supabase/functions/family` is the only way to the data and needs the family code. `./deploy.sh` puts it live
- `tests/server.test.mjs` checks the live server silently; `tests/audit.html` then `RUN()` checks every screen for text that does not fit
- No names, codes or family data belong in this folder
- `world.js` is the house at the top of every screen: time of day, weather (Open-Meteo, city only), kitchen light when dinner is decided, cars that are out, bin night
- `art/` pictures were modelled and rendered with three.js, kept outside this folder in `family-app-private/render`: `node server.mjs`, `node auto.mjs` (makes any missing picture), then `node pack.mjs`. Any new picture must also go in the `SHELL` list in `sw.js`
- Bin days: Brisbane City Council open data (CC BY 4.0), refreshed by the server; only a weekday and zone are stored
- Phone calendars subscribe with a private link per person; the kitchen tablet picks "This is a tablet for the kitchen" when it is set up and can only look
- Fonts and confetti are kept in the project, licences in `vendor/LICENSES.txt`
- Weekly dinners: recipes are locked in for a Monday to Sunday week (`fam_weeks`), and `groceryPlan` in `core.js` keeps the shopping list matching them. Ingredients are written "1 kg beef mince" for 5 people. `recipes.sql` holds the starter recipes
