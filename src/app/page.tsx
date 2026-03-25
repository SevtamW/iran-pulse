import { RefreshButton } from "@/components/refresh-button";
import { getBrief } from "@/lib/brief";
import { RISK_LABELS, SOURCE_GROUPS } from "@/lib/config";
import type { BriefMode, Confidence, RiskScore, Trend } from "@/lib/types";

export const dynamic = "force-dynamic";

function riskLevelLabel(score: number): string {
  if (score >= 5) {
    return "Critical";
  }
  if (score === 4) {
    return "High";
  }
  if (score === 3) {
    return "Elevated";
  }
  if (score === 2) {
    return "Watch";
  }
  return "Low";
}

function trendLabel(trend: Trend): string {
  if (trend === "up") {
    return "Rising";
  }
  if (trend === "down") {
    return "Easing";
  }
  return "Stable";
}

function confidenceCopy(confidence: Confidence): { label: string; hint: string } {
  if (confidence === "high") {
    return {
      label: "Well confirmed",
      hint: "Backed by several credible or authoritative sources."
    };
  }

  if (confidence === "medium") {
    return {
      label: "Partly confirmed",
      hint: "Supported by some reporting, but still needs more confirmation."
    };
  }

  return {
    label: "Still emerging",
    hint: "Early or disputed reporting that should be treated carefully."
  };
}

function modeCopy(mode: BriefMode): string {
  if (mode === "live") {
    return "Live update";
  }
  if (mode === "error") {
    return "Needs retry";
  }
  return "Setup / sample mode";
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function faviconUrl(domain: string): string {
  return `https://www.google.com/s2/favicons?sz=64&domain_url=${encodeURIComponent(`https://${domain}`)}`;
}

function domainUrl(domain: string): string {
  return `https://${domain}`;
}

function shortSourceLabel(domain: string): string {
  const labels: Record<string, string> = {
    "apnews.com": "AP",
    "reuters.com": "Reuters",
    "bbc.com": "BBC",
    "npr.org": "NPR",
    "aljazeera.com": "Al Jazeera",
    "iaea.org": "IAEA",
    "travel.state.gov": "U.S. State Dept",
    "tasnimnews.com": "Tasnim",
    "mehrnews.com": "Mehr",
    "en.mehrnews.com": "Mehr",
    "presstv.ir": "Press TV",
    "iranintl.com": "Iran Intl"
  };

  return labels[domain] || domain;
}

function highestRisk(risks: RiskScore[]): RiskScore {
  return [...risks].sort((a, b) => b.score - a.score)[0];
}

function footerDisclaimer(): string {
  return "Based on curated reporting and official sources. Verify critical decisions with the linked pages.";
}

const RISK_HEADLINES: Record<
  RiskScore["id"],
  { label: string; detail: string }
> = {
  security: {
    label: "Security Risk",
    detail: "Strikes, military activity, and physical safety"
  },
  travel: {
    label: "Travel Risk",
    detail: "Consular access, aviation, and movement"
  },
  energy: {
    label: "Energy And Shipping",
    detail: "Oil, shipping lanes, and chokepoints"
  },
  markets: {
    label: "Market Impact",
    detail: "Prices, volatility, and investor reaction"
  },
  internet: {
    label: "Information Risk",
    detail: "Censorship, outages, and disinformation"
  }
};

export default async function HomePage() {
  const brief = await getBrief();
  const mainRisk = highestRisk(brief.riskScores);
  const referencedDomains = Array.from(
    new Set([
      ...brief.topDevelopments.flatMap((item) => item.sourceDomains),
      ...brief.riskScores.flatMap((item) => item.sourceDomains)
    ])
  ).filter((domain) => !brief.sources.some((source) => source.domain === domain));
  const visibleSourceGroups = Object.entries(SOURCE_GROUPS)
    .map(([key, group]) => ({
      key,
      label: group.label,
      description: group.description,
      items: brief.sources.filter((source) => source.group === key)
    }))
    .filter((group) => group.items.length > 0);
  const unmatchedSources = brief.sources.filter((source) => source.group === "other");
  const hasDirectLinks = visibleSourceGroups.length > 0 || unmatchedSources.length > 0;
  const showNotice = brief.mode !== "live";

  return (
    <main className="pageShell">
      <section className="hero">
        <div className="heroCopy">
          <p className="eyebrow">Situation Overview</p>
          <h1>Iran Pulse</h1>
          <p className="heroSummary">{brief.executiveSummary}</p>

          {showNotice ? <p className={`noticeBanner notice-${brief.mode}`}>{brief.statusNote}</p> : null}
        </div>

        <aside className="heroCard">
          <div className="heroMetaBlock heroSignalBlock">
            <span className="heroMetaLabel">Current headline signal</span>
            <strong className="heroSignalTitle">
              {RISK_LABELS[mainRisk.id]}: {riskLevelLabel(mainRisk.score)}
            </strong>
            <p className="heroSignalText">{mainRisk.rationale}</p>
            <div className="heroAtGlance">
              <div className="heroAtGlanceCard">
                <span>Score</span>
                <strong>{mainRisk.score}/5</strong>
              </div>
              <div className="heroAtGlanceCard">
                <span>Trend</span>
                <strong>{trendLabel(mainRisk.trend)}</strong>
              </div>
            </div>
            {mainRisk.sourceDomains.length > 0 ? (
              <div className="heroSourceRow">
                <span className="heroSourceLabel">Based on</span>
                <div className="heroSourceChips">
                  {mainRisk.sourceDomains.slice(0, 3).map((domain) => (
                    <a
                      className="heroSourceChip"
                      href={domainUrl(domain)}
                      target="_blank"
                      rel="noreferrer"
                      key={domain}
                    >
                      <img
                        className="sourceIcon"
                        src={faviconUrl(domain)}
                        alt=""
                        width={16}
                        height={16}
                      />
                      <span>{shortSourceLabel(domain)}</span>
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="heroStatusRow">
              <span className={`pill pill-${brief.mode}`}>{modeCopy(brief.mode)}</span>
              <span className="heroUpdatedText">Updated {formatTimestamp(brief.generatedAt)}</span>
            </div>
          </div>

          <RefreshButton />
        </aside>
      </section>

      <section className="grid">
        <article className="panel span3">
          <div className="panelHeader">
            <div>
              <p className="sectionLabel">Risk Snapshot</p>
              <p className="panelIntro">
                The five cards below show where risk is highest right now. 1 means low concern. 5 means critical concern.
              </p>
            </div>
          </div>

          <div className="riskGrid">
            {brief.riskScores.map((risk) => (
              <div className={`riskCard risk-${risk.score}`} key={risk.id}>
                <div className="riskTop">
                  <div className="riskHeading">
                    <span className="riskEyebrow">{RISK_HEADLINES[risk.id].label}</span>
                    <h2>{RISK_HEADLINES[risk.id].detail}</h2>
                  </div>
                  <span className={`trend trend-${risk.trend}`}>{trendLabel(risk.trend)}</span>
                </div>
                <div className="riskScore">
                  <strong>{risk.score}</strong>
                  <div className="riskScaleText">
                    <span className="riskLevelText">{riskLevelLabel(risk.score)}</span>
                    <span>out of 5</span>
                  </div>
                </div>
                <p>{risk.rationale}</p>
                <p className="metaLine">
                  {RISK_LABELS[risk.id]} sources: {risk.sourceDomains.join(", ")}
                </p>
              </div>
            ))}
          </div>
        </article>

        <article className="panel span2">
          <div className="panelHeader">
            <div>
              <span className="sectionTag sectionTag-now">Now</span>
              <p className="sectionLabel">What Changed Most</p>
              <p className="panelIntro">
                Fresh developments or newly confirmed changes from the latest reporting window.
              </p>
            </div>
          </div>

          <div className="stack">
            {brief.topDevelopments.map((item) => {
              const confidence = confidenceCopy(item.confidence);

              return (
                <div className="itemCard" key={item.title}>
                  <div className="itemHeader">
                    <h2>{item.title}</h2>
                    <span className={`confidence confidence-${item.confidence}`}>
                      {confidence.label}
                    </span>
                  </div>
                  <p>{item.summary}</p>
                  <p className="metaLine">{confidence.hint}</p>
                  <p className="metaLine">Seen in: {item.sourceDomains.join(", ")}</p>
                </div>
              );
            })}
          </div>
        </article>

        <article className="panel">
          <span className="sectionTag sectionTag-next">Next</span>
          <p className="sectionLabel">Signals To Watch</p>
          <p className="panelIntro">
            These are not confirmed shifts yet. They are the signals most likely to change the picture on the next update.
          </p>
          <ul className="simpleList">
            {brief.watchlist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>

        <article className="panel span2">
          <span className="sectionTag sectionTag-context">Context</span>
          <p className="sectionLabel">Useful Context</p>
          <p className="panelIntro">
            Concrete reference points that help interpret the situation. These add context and are not necessarily new developments.
          </p>
          <div className="metrics">
            {brief.keyMetrics.map((metric) => (
              <div className="metricCard" key={metric.label}>
                <span className="metricLabel">{metric.label}</span>
                <p className="metricValue">{metric.value}</p>
                <p>{metric.context}</p>
              </div>
            ))}
          </div>
        </article>

        <article className="panel">
          <p className="sectionLabel">Open Questions</p>
          <p className="panelIntro">
            Points that are still unclear, disputed, or too early to call even after cross-checking.
          </p>
          <ul className="simpleList">
            {brief.uncertainties.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>

        <article className="panel span3">
          <div className="panelHeader">
            <div>
              <p className="sectionLabel">Sources And Outlets</p>
              <p className="panelIntro">
                Exact article links when available. Otherwise, referenced outlets.
              </p>
            </div>
          </div>

          {!hasDirectLinks ? (
            referencedDomains.length > 0 ? (
              <p className="mutedText">No exact article links returned in this refresh.</p>
            ) : (
              <p className="mutedText">No links yet.</p>
            )
          ) : (
            <div className="sourcesGrid">
              {visibleSourceGroups.map((group) => (
                <div className="sourceGroup" key={group.key}>
                  <div className="sourceHeader">
                    <div>
                      <h2>{group.label}</h2>
                      <p>{group.description}</p>
                    </div>
                    <span className="sourceCount">
                      {group.items.length} {group.items.length === 1 ? "link" : "links"}
                    </span>
                  </div>

                  <div className="sourceCards">
                    {group.items.map((source) => (
                      <a
                        className="sourceCard"
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        key={source.url}
                      >
                        <div className="sourceIdentity">
                          <img
                            className="sourceIcon"
                            src={faviconUrl(source.domain)}
                            alt=""
                            width={20}
                            height={20}
                          />
                          <div>
                            <strong>{source.title}</strong>
                            <span>{source.domain}</span>
                          </div>
                        </div>
                        <span className="sourceOpen">Open link</span>
                      </a>
                    ))}
                  </div>
                </div>
              ))}

              {unmatchedSources.length > 0 ? (
                <div className="sourceGroup">
                  <div className="sourceHeader">
                    <div>
                      <h2>Additional Links</h2>
                      <p>Useful links that do not fit the main source categories above.</p>
                    </div>
                    <span className="sourceCount">
                      {unmatchedSources.length} {unmatchedSources.length === 1 ? "link" : "links"}
                    </span>
                  </div>
                  <div className="sourceCards">
                    {unmatchedSources.map((source) => (
                      <a
                        className="sourceCard"
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        key={source.url}
                      >
                        <div className="sourceIdentity">
                          <img
                            className="sourceIcon"
                            src={faviconUrl(source.domain)}
                            alt=""
                            width={20}
                            height={20}
                          />
                          <div>
                            <strong>{source.title}</strong>
                            <span>{source.domain}</span>
                          </div>
                        </div>
                        <span className="sourceOpen">Open link</span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {referencedDomains.length > 0 ? (
            <div className="outletFallback">
              <div className="sourceHeader">
                <div>
                  <h2>Also Referenced</h2>
                  <p>
                    These outlets were used in the briefing logic, but this refresh did not return a direct article URL for them.
                  </p>
                </div>
                <span className="sourceCount">
                  {referencedDomains.length} {referencedDomains.length === 1 ? "outlet" : "outlets"}
                </span>
              </div>

              <div className="outletPills">
                {referencedDomains.map((domain) => (
                  <a
                    className="outletPill"
                    href={domainUrl(domain)}
                    target="_blank"
                    rel="noreferrer"
                    key={domain}
                  >
                    <img
                      className="sourceIcon"
                      src={faviconUrl(domain)}
                      alt=""
                      width={18}
                      height={18}
                    />
                    <span>{domain}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </article>
      </section>

      <footer className="pageFooter">
        <p>{footerDisclaimer()}</p>
      </footer>
    </main>
  );
}
