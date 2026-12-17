import Link from 'next/link';
import { fmtDate, fmtRange } from '@/lib/format';
import { isoDow, histKey, type BrandHistory, type Suggestion } from '@/lib/insightsCore';
import { applySuggestion, applyHighSuggestions, dismissSuggestion, undoSuggestion } from '@/app/admin/actions';

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-SG');
const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS = ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const CONF_LABEL = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' } as const;
const hh = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':00';

/** Bars of median sales per hour, with the current slot in orange and the suggested one in green. */
function Bars({ items }: { items: { key: string; label: string; n: number; v: number; cur?: boolean; best?: boolean }[] }) {
  const max = Math.max(...items.map(i => i.v), 1);
  return (
    <div className="ins-chart" role="img" aria-label={items.map(i => `${i.label}: ${money(i.v)} per hour from ${i.n} streams`).join('; ')}>
      <div className="ins-bars">
        {items.map(i => (
          <div key={i.key} className={'ins-bar' + (i.cur ? ' cur' : '') + (i.best ? ' best' : '')}>
            <span className="v">{money(i.v)}</span>
            <i style={{ height: Math.max(4, (i.v / max) * 100) + '%' }} />
          </div>
        ))}
      </div>
      <div className="ins-x">{items.map(i => <div key={i.key}><b>{i.label}</b>{i.n}</div>)}</div>
    </div>
  );
}

export default function InsightsPanel({ runId, suggestions, applied, history, returnTo, minConf, open, pastCount, pastFrom, pastTo, tentative }: {
  runId: number; suggestions: Suggestion[]; applied: any[]; history: Map<string, BrandHistory>; returnTo: string;
  minConf: 'medium' | 'low' | 'high'; open: boolean; pastCount: number; pastFrom?: string; pastTo?: string; tentative: number;
}) {
  const rank = { high: 3, medium: 2, low: 1 } as const;
  const shown = suggestions.filter(s => rank[s.confidence] >= rank[minConf]);
  const hidden = suggestions.length - shown.length;
  const total = shown.reduce((a, s) => a + s.gain, 0);
  const high = suggestions.filter(s => s.confidence === 'high').length;
  if (!pastCount) return null;
  const confHref = (c: string) => {
    const u = new URL(returnTo, 'http://x');
    if (c === 'medium') u.searchParams.delete('ic'); else u.searchParams.set('ic', c);
    u.searchParams.set('ins', '1');
    return u.pathname + u.search + '#insights';
  };
  const hidden_ = (k: string, v: string | number) => <input type="hidden" name={k} value={v} />;

  return (
    <details className="insights" id="insights" open={open || undefined}>
      <summary>
        <span className="ins-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" /></svg>
        </span>
        {shown.length
          ? <span><strong>{shown.length} suggestion{shown.length === 1 ? '' : 's'} from past sales</strong> could add about <strong>+{money(total)}</strong>. Nothing changes until you approve it.</span>
          : applied.length && !hidden ? <span><strong>All suggestions from past sales dealt with.</strong> Expand to see or undo what was applied.</span>
          : <span><strong>No suggestions from past sales</strong>{hidden ? ` at this confidence (${hidden} lower-confidence hidden)` : ': the tentative streams already sit in good slots, or no better slot is free'}.</span>}
        {applied.length > 0 && <span className="ins-applied-count">{applied.length} applied</span>}
        <span className="ins-toggle">Review</span>
      </summary>

      <div className="ins-body">
        <div className="ins-head">
          <p className="small muted" style={{ margin: 0 }}>
            Checked {tentative} tentative stream{tentative === 1 ? '' : 's'} against {pastCount.toLocaleString('en-SG')} past streams with sales
            {pastFrom ? ` (${fmtDate(pastFrom, true)} to ${fmtDate(pastTo!, true)})` : ''}. A suggestion keeps the same host, length, platform and commitment,
            and only uses a slot where the host is available, a room is free and your planning rules hold. A better time on the same day always comes first; another day is
            suggested only when that day has nothing better free. BAU streams stay on BAU days, and Mega streams stay on the sale days of their commitment. Confirmed and pre-planned streams are never moved.
          </p>
          <div className="ins-controls">
            <span className="seg" role="tablist" aria-label="Confidence">
              {(['high', 'medium', 'low'] as const).map(c => (
                <Link key={c} href={confHref(c)} className={minConf === c ? 'on' : ''}>{c === 'high' ? 'High only' : c === 'medium' ? 'Medium and up' : 'All'}</Link>
              ))}
            </span>
            {high > 0 && (
              <form action={applyHighSuggestions}>
                {hidden_('runId', runId)}{hidden_('returnTo', returnTo)}
                <button type="submit">Apply all high-confidence ({high})</button>
              </form>
            )}
          </div>
        </div>

        {shown.map(s => {
          const h = history.get(histKey(s.brand, s.period));
          const mega = s.period === 'MEGA';
          const dayMoved = isoDow(s.to.date) !== isoDow(s.from.date);
          const curH = Math.floor(s.from.start_min / 60), newH = Math.floor(s.to.start_min / 60);
          const hours = h ? [...h.hours.entries()].sort((a, b) => a[0] - b[0]) : [];
          const days = h ? [...h.days.entries()].sort((a, b) => a[0] - b[0]) : [];
          const title = s.kind === 'time' ? 'Better time, same day' : mega ? 'Move to another ' + (s.sale ? 'sale day' : 'Mega day') : s.kind === 'day' ? 'Move to a stronger day' : 'Move to a better time and day';
          const hrCur = h?.hours.get(curH), hrNew = h?.hours.get(newH);
          const dCur = h?.days.get(isoDow(s.from.date)), dNew = h?.days.get(isoDow(s.to.date));
          return (
            <div key={s.streamId} className="ins-card" id={'sugg-' + s.streamId}>
              <div className="ins-top">
                <div>
                  <div className="ins-title"><span className="brand-pill">{s.brand}</span> <span className={'badge' + (mega ? ' mega' : '')}>{mega ? 'MEGA' : 'BAU'}</span> {title} <span className={'ins-conf ' + s.confidence}>{CONF_LABEL[s.confidence]}</span></div>
                  <div className="ins-move">
                    <div className="ins-slot"><span>Now</span><strong>{fmtDate(s.from.date)} · {fmtRange(s.from.start_min, s.from.end_min)}</strong>{s.host} · {s.platform}{s.from.room ? ' · ' + s.from.room : ''}</div>
                    <span className="ins-arrow" aria-hidden="true">&rarr;</span>
                    <div className="ins-slot to"><span>Suggested</span><strong>{fmtDate(s.to.date)} · {fmtRange(s.to.start_min, s.to.end_min)}</strong>{s.host} · {s.platform} · {s.to.room}</div>
                  </div>
                </div>
                <div className="ins-gain">
                  <div className="big">+{money(s.gain)}</div>
                  <div className="small muted">estimated for this stream<br />({money(s.gainPerHour)}/h × {Math.round((s.to.end_min - s.to.start_min) / 6) / 10} h{!mega && s.kind === 'time' ? ', adjusted for ' + DAYS[isoDow(s.to.date)] : ''})</div>
                </div>
              </div>
              <div className="ins-mid">
                <div>
                  <p className="small" style={{ margin: '0 0 6px' }}>
                    {s.brand} {mega ? 'Mega' : 'BAU'} streams starting at <strong>{hh(s.to.start_min)} make {money(hrNew?.med || 0)}/h</strong> (median of {hrNew?.n} streams)
                    {newH !== curH && <> against <strong>{money(hrCur?.med || 0)}/h at {hh(s.from.start_min)}</strong> ({hrCur?.n} streams)</>}.
                    {mega && s.to.date !== s.from.date && <> {fmtDate(s.to.date)} is {s.sale ? 'in the same commitment as ' + s.sale : 'another Mega day of this commitment'}.</>}
                    {!mega && dayMoved && dCur && dNew && <> {DAYS[isoDow(s.to.date)]} average {money(dNew.med)}/h ({dNew.n} streams) against {money(dCur.med)}/h on {DAYS[isoDow(s.from.date)]} ({dCur.n}).</>}
                    {s.confidence !== 'high' && <span className="muted"> {s.confidence === 'low' ? 'Low' : 'Medium'} confidence: some of these figures rest on few streams.</span>}
                  </p>
                  <div className="ins-charts">
                    <Bars items={hours.map(([hr, v]) => ({ key: 'h' + hr, label: String(hr).padStart(2, '0') + ':00', n: v.n, v: v.med, cur: hr === curH, best: hr === newH }))} />
                    {!mega && dayMoved && days.length > 1 && <Bars items={days.map(([d, v]) => ({ key: 'd' + d, label: DOW[d], n: v.n, v: v.med, cur: d === isoDow(s.from.date), best: d === isoDow(s.to.date) }))} />}
                  </div>
                </div>
                <ul className="ins-checks">
                  <li><span className="ok-text">&#10003;</span> {s.host} is available {fmtDate(s.to.date)}, {fmtRange(s.to.start_min, s.to.end_min)}</li>
                  <li><span className="ok-text">&#10003;</span> {s.to.room} is free then</li>
                  <li><span className="ok-text">&#10003;</span> {mega ? 'Stays on a sale day of the same Mega commitment' : s.to.date === s.from.date ? 'Same day, same brand and platform, so the commitment is unchanged' : 'Moves to another BAU day, same brand and platform, so the commitment is unchanged'}</li>
                  <li><span className="ok-text">&#10003;</span> Within {s.host}&rsquo;s daily limit, with no host, brand or device clash</li>
                </ul>
              </div>
              <div className="ins-foot">
                <span className="small muted">
                  {s.alternatives.length > 0 && <>Other options: {s.alternatives.map((a, i) => (
                    <form key={i} action={applySuggestion} className="ins-alt">
                      {hidden_('runId', runId)}{hidden_('returnTo', returnTo)}{hidden_('streamId', s.streamId)}{hidden_('date', a.date)}{hidden_('start', a.start_min)}
                      <button type="submit" className="link" title="Apply this option instead">{fmtDate(a.date)} {hh(a.start_min)} (+{money(a.gain)}{a.date !== s.from.date ? ', another day' : ''})</button>
                    </form>
                  ))}</>}
                </span>
                <span className="ins-btns">
                  <form action={dismissSuggestion}>
                    {hidden_('runId', runId)}{hidden_('returnTo', returnTo)}{hidden_('streamId', s.streamId)}{hidden_('date', s.to.date)}{hidden_('start', s.to.start_min)}{hidden_('end', s.to.end_min)}
                    <button type="submit" className="link">Dismiss</button>
                  </form>
                  <a className="button" href={`#s${s.streamId}`}>Show in list</a>
                  <form action={applySuggestion}>
                    {hidden_('runId', runId)}{hidden_('returnTo', returnTo)}{hidden_('streamId', s.streamId)}{hidden_('date', s.to.date)}{hidden_('start', s.to.start_min)}
                    <button type="submit" className="primary">Apply move</button>
                  </form>
                </span>
              </div>
            </div>
          );
        })}

        {applied.length > 0 && (
          <div className="ins-applied">
            <div className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Applied</div>
            {applied.map(a => (
              <div key={a.id} className="ins-applied-row">
                <span className="small">
                  <span className="ok-text">&#10003;</span> {a.stream?.brand ?? 'Stream'}{a.stream?.host_name ? ` (${a.stream.host_name})` : ''}: {fmtDate(a.from_date)} {fmtRange(a.from_start, a.from_end)} &rarr; {fmtDate(a.to_date)} {fmtRange(a.to_start, a.to_end)}
                  <span className="muted"> · est. +{money(Number(a.gain))} · by {String(a.author).split('@')[0]}</span>
                </span>
                <form action={undoSuggestion}>
                  {hidden_('runId', runId)}{hidden_('returnTo', returnTo)}{hidden_('actionId', a.id)}
                  <button type="submit">Undo</button>
                </form>
              </div>
            ))}
          </div>
        )}
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          Estimates use each brand&rsquo;s median sales per hour by start time (BAU adjusted for the weekday; Mega kept separate, since sale days sell differently), so one unusually big stream doesn&rsquo;t skew them.
          They don&rsquo;t account for who hosts, so treat them as a guide.
        </p>
      </div>
    </details>
  );
}
