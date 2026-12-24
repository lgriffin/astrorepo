import React, { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PageContainer } from '../components/common/PageContainer'
import { Card, EmptyState, LinkButton } from '../components/common/Card'
import { invoke } from '../hooks/useIPC'
import { ProgressStrip } from '../components/cockpit/ProgressStrip'
import { HiddenDataCard } from '../components/cockpit/HiddenDataCard'
import { ComingNightsCard } from '../components/cockpit/ComingNightsCard'
import { ClearSkiesCard } from '../components/cockpit/ClearSkiesCard'
import { LastNightCard } from '../components/night/LastNightCard'
import { SetupCard } from '../components/cockpit/SetupCard'
import { TonightHero } from '../components/cockpit/TonightHero'
import { Button, Skeleton } from '../components/ui'
import { useToast } from '../contexts/ToastContext'
import type { Recommendation, CockpitOverview, ForwardPlanView, ClearSkiesView, SkyInsightView } from '@shared/types'
import { localTime } from '../local-time'
import { upTimesLine } from '@shared/up-times'
import { splitRecommendations } from '@shared/recommendations'
import { OVERNIGHT_PLAN_LINK } from '@shared/overnight'
import { OvernightReport } from '../components/jobs/OvernightReport'
import { messierLink } from '@shared/navigation'
import { splitHomeActions, tonightSummary } from '@shared/tonight'
import { HOME_MORE_KEY, foldedCards, homeCards, moreLine, moreOpen, siteMissing, type FoldableCard } from '@shared/home'
import { missingForecast, rowLinks, showClearSkies, skyForNight } from '@shared/tonight-card'

/** A part of Home whose request failed, as opposed to one still loading (null). */
const FAILED = 'failed' as const
const PRIORITY_WORDS: Record<Recommendation['priority'], string> = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' }
const PRIORITY_DOT: Record<Recommendation['priority'], string> = { high: 'bg-astro-danger', medium: 'bg-astro-warning', low: 'bg-astro-success' }
/** Whether this screen chose to show every card on Home (EUX-020); blocked storage keeps them folded. */
function moreCached(): boolean {
  try {
    return moreOpen(window.localStorage.getItem(HOME_MORE_KEY))
  } catch {
    return false
  }
}

/** How often Home re-reads its suggestions, so a queued stack's line follows the job. */
const REFRESH_MS = 15_000

/** Reads one answer worked out for the site, and commits it only if no newer site was saved since (EUX-001). */
function forSite<T>(latest: React.MutableRefObject<number>, channel: string, set: (v: T | typeof FAILED) => void): Promise<void> {
  const request = latest.current
  return invoke<T>(channel)
    .then(v => { if (request === latest.current) set(v) })
    .catch(() => { if (request === latest.current) set(FAILED) })
}

/**
 * Home (specs/017-unified-ux, UX-006; led by Tonight since specs/041-look-and-feel V3): tonight's
 * sky, dark window, moon and best targets; what to shoot tonight and what is ready to process; the
 * next three nights' skies (specs/036-clear-skies); the coming nights and what is hiding in the
 * files; then how far the targets have got. Totals live on Insights. The cards rarely used fold
 * behind a More line at the foot (specs/046-everyday-ux, U7).
 */
export function Dashboard(): React.ReactElement {
  const navigate = useNavigate()
  // null while loading and FAILED when the request failed; each part loads on its own so a slow
  // or failing one never holds up the others.
  const [recommendations, setRecommendations] = useState<Recommendation[] | null | typeof FAILED>(null)
  const [cockpit, setCockpit] = useState<CockpitOverview | null | typeof FAILED>(null)
  const [plan, setPlan] = useState<ForwardPlanView | null | typeof FAILED>(null)
  const [skies, setSkies] = useState<ClearSkiesView | null | typeof FAILED>(null)
  const [insight, setInsight] = useState<SkyInsightView | null | typeof FAILED>(null)
  // Whether Get set up is on show; null until it has read the settings (EUX-001).
  const [setupShown, setSetupShown] = useState<boolean | null>(null)
  const { addToast } = useToast()
  const [more, setMore] = useState(moreCached)
  const toggleMore = (): void => {
    const next = !more
    setMore(next)
    try {
      window.localStorage.setItem(HOME_MORE_KEY, next ? '1' : '0')
    } catch {
      // Blocked storage only forgets the choice on the next start.
    }
  }
  // Only the newest recommendations request may update the list, so a slow old one never wins.
  const recommendationsRequest = useRef(0)

  const loadRecommendations = (): Promise<void> => {
    const request = ++recommendationsRequest.current
    return invoke<{ recommendations: Recommendation[] }>('recommendations:list')
      .then(r => request === recommendationsRequest.current && setRecommendations(r.recommendations))
      // A refresh that fails keeps the list already shown; only a first load that fails says so.
      .catch(() => request === recommendationsRequest.current && setRecommendations(prev => (Array.isArray(prev) ? prev : FAILED)))
      .then(() => undefined)
  }
  const loadCockpit = (): Promise<void> =>
    invoke<CockpitOverview>('cockpit:overview')
      .then(setCockpit)
      .catch(() => setCockpit(FAILED))
  // Answers worked out for the site commit only for the newest site, so one asked for before a
  // site was saved never hides the cards after it (EUX-001).
  const siteRequest = useRef(0)
  const loadPlan = (): Promise<void> => forSite<ForwardPlanView>(siteRequest, 'planning:forward', setPlan)
  const loadSkies = (): Promise<void> => forSite<ClearSkiesView>(siteRequest, 'weather:outlook', setSkies)
  const loadInsight = (): Promise<void> => forSite<SkyInsightView>(siteRequest, 'sky:insight', setInsight)

  useEffect(() => {
    // The forecast asks services on the network, so it loads on its own like the plan.
    void loadSkies()
    void loadInsight()
    void loadRecommendations()
    void loadCockpit()
    // Planning computes a year of nights, so it loads on its own and never holds up the page.
    void loadPlan()
    // A stack that starts, finishes or is cancelled changes what its suggestion says (UX-007).
    const timer = setInterval(() => void loadRecommendations(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [])


  const dismiss = (rec: Recommendation) => {
    invoke<{ dismissed: boolean }>('cockpit:dismiss', { suggestion_id: rec.id })
      .then(result => {
        if (result.dismissed) {
          setRecommendations(prev => (Array.isArray(prev) ? prev.filter(r => r.id !== rec.id) : prev))
          addToast(`Hidden until ${rec.targetName ?? 'the target'} gets new data`, 'success')
          return
        }
        // The data moved on since the list was loaded, so the suggestion it showed no longer exists.
        addToast('That suggestion has changed; the list is refreshed', 'info')
        return loadRecommendations()
      })
      .catch(() => addToast('Could not dismiss that suggestion', 'error'))
  }

  const { nextActions, otherChecks } = splitRecommendations(Array.isArray(recommendations) ? recommendations : [])

  const recommendationRow = (rec: Recommendation) => {
    // The title opens the target; a button only for somewhere else to go (EUX-006).
    const { titleTo, button } = rowLinks(rec)
    return (
      <li key={rec.id} className="flex items-start gap-3 py-3">
        <span
          role="img"
          aria-label={PRIORITY_WORDS[rec.priority]}
          title={PRIORITY_WORDS[rec.priority]}
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[rec.priority]}`}
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-astro-text font-medium">
            {titleTo ? <Link to={titleTo} className="hover:text-astro-accent hover:underline">{rec.title}</Link> : rec.title}
          </p>
          {rec.times && <p className="mt-0.5 text-xs text-astro-text tabular-nums">{upTimesLine(rec.times, localTime)}</p>}
          {rec.description && <p className="text-xs text-astro-muted mt-0.5">{rec.description}</p>}
          {rec.queued && <p className="text-xs text-astro-accent mt-0.5">{rec.queued}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {button && (
            <Button size="sm" onClick={() => navigate(button.to)}>
              {button.label}
            </Button>
          )}
          {rec.dismissible && !rec.queued && (
            <Button size="sm" variant="ghost" onClick={() => dismiss(rec)} title="Hide until this target gets new data">
              Dismiss
            </Button>
          )}
        </div>
      </li>
    )
  }

  const actionsCard = (title: string, items: Recommendation[], empty: React.ReactNode, action?: React.ReactNode) => (
    <Card title={title} action={action}>
      {recommendations === null ? (
        <div className="space-y-3"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-2/3" /></div>
      ) : recommendations === FAILED ? (
        <EmptyState action={<LinkButton onClick={() => { setRecommendations(null); void loadRecommendations() }}>Try again</LinkButton>}>Could not work out the next actions.</EmptyState>
      ) : items.length === 0 ? (
        empty
      ) : (
        <ul className="divide-y divide-astro-border -my-3">{items.slice(0, 6).map(recommendationRow)}</ul>
      )}
    </Card>
  )

  // A site set from Home: everything worked out from it is read again.
  const siteSaved = (): void => {
    siteRequest.current++
    setPlan(null)
    setSkies(null)
    setInsight(null)
    void loadPlan()
    void loadSkies()
    void loadInsight()
    void loadRecommendations()
  }
  const status = (v: { status: string } | null | typeof FAILED) => (v && v !== FAILED ? v.status : null)
  // Until the site is set, Home asks for it once and leaves out the cards that need it (EUX-001).
  const cards = homeCards(siteMissing([status(plan), status(skies), status(insight)]), setupShown)
  const show = (card: Parameters<typeof cards.includes>[0]) => cards.includes(card)

  const { shoot, ahead, process } = splitHomeActions(nextActions)
  // The cards rarely used fold behind the More line, unless one holds something urgent (EUX-020, EUX-021).
  const targetsLoaded = cockpit !== null && cockpit !== FAILED
  const present: FoldableCard[] = [
    ...(show('coming-nights') ? ['coming-nights' as const] : []),
    ...(ahead.length > 0 ? ['plan-ahead' as const] : []),
    ...(targetsLoaded ? ['targets' as const] : []),
    ...(otherChecks.length > 0 ? ['other-checks' as const] : [])
  ]
  // A card that failed to load stays out too, so its Try again is never folded away.
  const urgent: FoldableCard[] = [
    ...(plan === FAILED ? ['coming-nights' as const] : []),
    ...(ahead.some(r => r.priority === 'high') ? ['plan-ahead' as const] : []),
    ...(otherChecks.some(r => r.priority === 'high') ? ['other-checks' as const] : [])
  ]
  const folded = foldedCards(more, present, urgent)
  const open = (card: FoldableCard) => !folded.includes(card)
  const moreText = moreLine(more, present, urgent)
  const summary = tonightSummary(skies === FAILED ? null : skies, plan === FAILED ? null : plan)
  // Tonight's darkness is worked out for the site and night the plan uses, and agrees with how dark the plan found it.
  const planNight = plan && plan !== FAILED && plan.status === 'ok' ? plan.tonight?.night ?? plan.night ?? null : null
  const tonightSite = plan && plan !== FAILED && plan.status === 'ok' && planNight
    ? {
        latitudeDeg: plan.site.latitudeDeg,
        night: planNight,
        planned: !plan.tonight ? ('short' as const) : plan.tonight.darkness === 'astronomical' ? ('full' as const) : ('nautical' as const)
      }
    : null

  // Tonight's sky only for the plan's night, so the card never mixes two nights.
  const sky = insight === FAILED ? FAILED : skyForNight(insight, planNight)
  const tonightSky = sky === FAILED ? ('failed' as const) : sky === 'other-night' ? sky : sky?.status === 'ok' ? sky : null

  return (
    <PageContainer
      actions={
        <Button onClick={() => navigate('/sessions/new')}>Log a night</Button>
      }
    >
      <div className="space-y-4">
        <SetupCard onShown={setSetupShown} onSiteSaved={siteSaved} />

        {(show('tonight') || show('site-prompt')) && (
          <TonightHero
            summary={summary}
            loading={skies === null || plan === null}
            site={tonightSite}
            askSite={show('site-prompt')}
            onSiteSaved={siteSaved}
            insight={tonightSky}
            forecast={missingForecast(skies === FAILED ? null : skies, insight === FAILED ? null : insight, planNight)}
            onRetryInsight={() => { setInsight(null); void loadInsight() }}
          />
        )}

        <OvernightReport home />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {show('shoot') && actionsCard(
            'Shoot tonight',
            shoot,
            <EmptyState>Nothing of yours is waiting on tonight's sky. Targets with work left appear here when they are up.</EmptyState>
          )}
          {actionsCard(
            'Ready to process',
            process,
            <EmptyState action={<LinkButton onClick={() => navigate('/library')}>Scan your library</LinkButton>}>
              Nothing to stack right now. Data ready to stack appears here as you capture.
            </EmptyState>,
            process.some(r => r.category === 'stacking' && !r.queued) && <LinkButton onClick={() => navigate(OVERNIGHT_PLAN_LINK)}>Plan tonight's run</LinkButton>
          )}
        </div>

        <LastNightCard />

        {/* Clear skies only when it adds to Tonight: not with the forecast off or no night forecast (EUX-005). */}
        {!show('clear-skies') || !showClearSkies(skies) ? null : skies === null ? (
          <Card title="Clear skies"><Skeleton className="h-24 w-full" label="Looking at the forecast for the next three nights" /></Card>
        ) : skies === FAILED ? (
          <Card title="Clear skies">
            <EmptyState action={<LinkButton onClick={() => { setSkies(null); void loadSkies() }}>Try again</LinkButton>}>Could not read the forecast.</EmptyState>
          </Card>
        ) : (
          <ClearSkiesCard outlook={skies} />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {!show('coming-nights') || !open('coming-nights') ? null : plan === null ? (
            <Card title="Coming nights"><Skeleton className="h-16 w-full" label="Working out the coming nights" /></Card>
          ) : plan === FAILED ? (
            <Card title="Coming nights">
              <EmptyState action={<LinkButton onClick={() => { setPlan(null); void loadPlan() }}>Try again</LinkButton>}>Could not work out the coming nights.</EmptyState>
            </Card>
          ) : (
            <ComingNightsCard plan={plan} />
          )}
          {ahead.length > 0 && open('plan-ahead') && (
            <Card title="Plan ahead">
              <ul className="divide-y divide-astro-border -my-3">{ahead.slice(0, 6).map(recommendationRow)}</ul>
            </Card>
          )}
          {cockpit === null ? (
            <Card title="Hidden in your files"><Skeleton className="h-16 w-full" label="Looking through your files" /></Card>
          ) : cockpit === FAILED ? (
            <Card title="Hidden in your files">
              <EmptyState action={<LinkButton onClick={() => { setCockpit(null); void loadCockpit() }}>Try again</LinkButton>}>Could not look through your files.</EmptyState>
            </Card>
          ) : (
            <HiddenDataCard items={cockpit.hidden} onChanged={() => void loadCockpit()} />
          )}
        </div>

        {targetsLoaded && open('targets') && (
          <Card
            title="Where your targets are"
            action={
              <div className="flex gap-3">
                <LinkButton onClick={() => navigate(messierLink())}>View the Messier mosaic</LinkButton>
                <LinkButton onClick={() => navigate('/targets')}>Open Targets</LinkButton>
              </div>
            }
          >
            <ProgressStrip progress={cockpit.progress} />
          </Card>
        )}

        {otherChecks.length > 0 && open('other-checks') && (
          <Card title="Other checks">
            <ul className="divide-y divide-astro-border -my-3">{otherChecks.slice(0, 6).map(recommendationRow)}</ul>
          </Card>
        )}

        {moreText && (
          <button
            type="button"
            onClick={toggleMore}
            aria-expanded={more}
            className="flex w-full items-center gap-2 rounded border border-dashed border-astro-border px-4 py-2 text-left text-sm text-astro-muted hover:text-astro-accent hover:border-astro-accent"
          >
            <span aria-hidden="true">{more ? '−' : '+'}</span>
            {moreText}
          </button>
        )}

        <p className="text-xs text-astro-muted">
          Totals, catalogue progress and trends are on{' '}
          <button onClick={() => navigate('/insights')} className="text-astro-accent hover:underline">
            Insights
          </button>
          .
        </p>
      </div>
    </PageContainer>
  )
}
