# Iran Pulse

Open-source MVP for a clear Iran situation overview built on a clean Next.js install with a lightweight OpenAI integration.

## Product shape

The first version is intentionally focused on repeat utility:

- Executive summary
- Top developments
- Risk scores
- Key metrics
- Uncertainties
- Transparent source list

Social media aggregation is deliberately not part of the MVP because it adds noise and verification risk too early.

## Getting Started

1. Create a local environment file:

```bash
cp .env.example .env
```

2. Set your OpenAI key in `.env`

3. Start the app:

```bash
npm run dev
```

4. Open [http://localhost:3000](http://localhost:3000)

If no API key is present, the app renders in demo mode with placeholder content but keeps the full product structure visible.

## Environment variables

```bash
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-5-mini
CACHE_TTL_MINUTES=60
OPENAI_TIMEOUT_MS=45000
```

`OPENAI_MODEL` can be changed later, but `gpt-5-mini` is the better default for first tests because OpenAI documents it as a faster, cost-efficient GPT-5 variant and lists `web_search` as supported.

## Source strategy

- International: Reuters, AP, BBC, NPR, Al Jazeera
- Iranian official or state-aligned: IRNA, Tasnim, Mehr, PressTV
- Independent or exile: Iran International
- Institutions: IAEA, travel advisories, and similar official notices

The tool does not treat all source groups as equally reliable. It uses them to compare, cross-check, and surface uncertainty.

## Refresh behavior

- The page loads the latest cached brief immediately
- If a cached live brief is stale, the app schedules a background refresh and keeps the current page responsive
- The first live briefing is started manually from the page
- Manual refresh runs in the background and reloads the page when the job completes

## Notes

- Everything is isolated to this project folder
- No global runtimes or shared versions are modified
- No git remote is configured by default
- Server logs use the `[iran-pulse:*]` prefix for easier filtering during local debugging
- If model output cannot be parsed, the raw payload is stored in `.data/last-openai-response.json`
