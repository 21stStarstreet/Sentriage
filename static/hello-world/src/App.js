import React, { useEffect, useState } from 'react';
import { events, invoke, router } from '@forge/bridge';

// Sentriage issue panel (Custom UI, rendered in an iframe inside Jira).
//
// All clinical logic runs on the backend (src/triage.js + src/engine). The
// panel only displays the assessment, collects the structured referral
// fields, and asks the backend to save them or to confirm the result.

const URGENCY_STYLE = {
  SAME_DAY: { text: 'Same-day specialist assessment', bg: '#DE350B' },
  PRIORITY: { text: 'Priority', bg: '#FF8B00' },
  ROUTINE: { text: 'Routine referral', bg: '#0052CC' },
  NOT_INDICATED: { text: 'Referral not indicated', bg: '#00875A' },
  CLINICIAN_REVIEW: { text: 'Clinician review needed', bg: '#5243AA' },
  INCOMPLETE: { text: 'Incomplete referral', bg: '#6B778C' },
};

const SEVERITY_TEXT = {
  MODERATE_TO_SEVERE: 'Moderate-to-severe',
  MILD: 'Mild',
  UNCLASSIFIED: 'Unclassified (scores fit neither definition)',
  UNKNOWN: 'Not yet determined',
};

const COLORS = { border: '#DFE1E6', subtle: '#6B778C', warnBg: '#FFFAE6', warnBorder: '#FFE380', infoBg: '#DEEBFF', errorText: '#DE350B' };

const box = { border: `1px solid ${COLORS.border}`, borderRadius: 4, padding: 10, marginTop: 10 };
const sectionTitle = { fontWeight: 600, marginBottom: 4 };
const small = { color: COLORS.subtle, fontSize: 12 };
const button = (primary) => ({
  padding: '6px 12px',
  borderRadius: 3,
  border: 'none',
  cursor: 'pointer',
  fontWeight: 500,
  background: primary ? '#0052CC' : '#F4F5F7',
  color: primary ? 'white' : '#42526E',
  marginRight: 8,
});

function citation(c) {
  return `${c.source} ${c.location}`;
}

// --- Assessment display -------------------------------------------------------

function UrgencyHeader({ assessment }) {
  const style = URGENCY_STYLE[assessment.urgency] || URGENCY_STYLE.INCOMPLETE;
  return (
    <div>
      <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: 4, color: 'white', background: style.bg, fontWeight: 600 }}>
        {style.text}
      </span>
      <span style={{ marginLeft: 10, ...small }}>Severity: {SEVERITY_TEXT[assessment.severity] || assessment.severity}</span>
      {assessment.confirmedTier && assessment.couldEscalateTo.length > 0 && (
        <div style={{ ...small, marginTop: 6 }}>
          Confirmed at {URGENCY_STYLE[assessment.confirmedTier]?.text || assessment.confirmedTier}; could rise to{' '}
          {assessment.couldEscalateTo.map((t) => URGENCY_STYLE[t]?.text || t).join(' / ')} depending on the missing information below.
        </div>
      )}
    </div>
  );
}

function AppliedRules({ rules }) {
  const applied = rules.filter((r) => r.outcome === true);
  if (applied.length === 0) return null;
  return (
    <div style={box}>
      <div style={sectionTitle}>Rules that applied</div>
      {applied.map((r) => (
        <div key={r.id} style={{ marginTop: 6 }}>
          <div>
            <strong>{r.id}</strong> {r.name}
          </div>
          {r.evidence.length > 0 && <div style={{ fontSize: 13 }}>{r.evidence.join(' · ')}</div>}
          <div style={small}>{r.citations.map(citation).join('; ')}</div>
        </div>
      ))}
    </div>
  );
}

function Flags({ assessment }) {
  const conflicts = assessment.rules.filter((r) => r.outcome === 'conflict');
  const otherFlags = assessment.flags.filter((f) => f.type !== 'GUIDELINE_CONFLICT');
  if (conflicts.length === 0 && otherFlags.length === 0) return null;
  return (
    <div style={{ ...box, background: COLORS.warnBg, borderColor: COLORS.warnBorder }}>
      <div style={sectionTitle}>For clinician review</div>
      {conflicts.map((r) => (
        <div key={r.id} style={{ marginTop: 6 }}>
          <div>
            <strong>Sources disagree:</strong> {r.name}
          </div>
          {r.bySource.map((b) => (
            <div key={b.source} style={{ fontSize: 13, marginLeft: 8 }}>
              {b.source} {b.locations.join(', ')}: {b.outcome === true ? 'yes' : b.outcome === false ? 'no' : 'undetermined'}
              {b.evidence.length > 0 ? ` (${b.evidence.join(', ')})` : ''}
            </div>
          ))}
        </div>
      ))}
      {otherFlags.map((f) => (
        <div key={f.type} style={{ marginTop: 6, fontSize: 13 }}>
          {f.message}
        </div>
      ))}
    </div>
  );
}

function MissingInfo({ missing }) {
  if (missing.length === 0) return null;
  return (
    <div style={box}>
      <div style={sectionTitle}>Information needed to complete triage</div>
      <div style={{ fontSize: 13 }}>{missing.map((m) => m.label).join(' · ')}</div>
    </div>
  );
}

function RulesSource({ source }) {
  if (source.kind === 'confluence') {
    return (
      <div style={{ ...small, marginTop: 10 }}>
        Rules: Confluence page{' '}
        {source.url ? (
          <a href="#" onClick={(e) => { e.preventDefault(); router.open(source.url); }}>
            {source.title}
          </a>
        ) : (
          source.title
        )}{' '}
        (version {source.version}
        {source.via === 'synced' && source.syncedAt ? `, synced ${new Date(source.syncedAt).toLocaleString()}` : ''})
      </div>
    );
  }
  return (
    <div style={{ ...box, background: COLORS.infoBg, borderColor: COLORS.infoBg, fontSize: 13 }}>
      Using Sentriage's built-in verified rules. {source.reason}
      {source.errors?.length > 0 && (
        <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
          {source.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Referral form ----------------------------------------------------------------

function ReferralForm({ schema, initial, suggestions, onSaved }) {
  const [values, setValues] = useState(() => {
    const v = {};
    for (const f of schema) v[f.key] = initial[f.key] ?? null;
    return v;
  });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState([]);

  const set = (key, value) => setValues((prev) => ({ ...prev, [key]: value }));
  const pending = suggestions.filter((s) => values[s.field] === null);

  const save = async () => {
    setSaving(true);
    setErrors([]);
    try {
      const result = await invoke('saveReferral', { fields: values });
      if (result.ok) onSaved();
      else setErrors(result.errors || ['Saving failed.']);
    } catch (e) {
      setErrors(['Saving failed.']);
    }
    setSaving(false);
  };

  const numbers = schema.filter((f) => f.kind === 'number');
  const bools = schema.filter((f) => f.kind === 'bool');

  return (
    <div style={box}>
      <div style={sectionTitle}>Referral details</div>
      <div style={small}>Blank or "Unknown" means not known. Unknown is never treated as "No".</div>

      {pending.length > 0 && (
        <div style={{ ...box, background: COLORS.infoBg, borderColor: COLORS.infoBg }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>Numbers found in the referral text (not used until you accept them):</div>
          {pending.map((s) => (
            <div key={s.field} style={{ fontSize: 13, marginTop: 2 }}>
              {schema.find((f) => f.key === s.field)?.label}: <strong>{s.value}</strong> <span style={small}>from "{s.snippet}"</span>{' '}
              <a href="#" onClick={(e) => { e.preventDefault(); set(s.field, s.value); }}>
                Use
              </a>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, marginTop: 10 }}>
        {numbers.map((f) => (
          <label key={f.key} style={{ fontSize: 13 }}>
            {f.label}
            <input
              type="number"
              value={values[f.key] ?? ''}
              onChange={(e) => set(f.key, e.target.value === '' ? null : Number(e.target.value))}
              style={{ display: 'block', width: '100%', padding: 4, marginTop: 2, boxSizing: 'border-box' }}
            />
          </label>
        ))}
      </div>

      <div style={{ marginTop: 10 }}>
        {bools.map((f) => (
          <div key={f.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 0', borderBottom: `1px solid ${COLORS.border}`, fontSize: 13 }}>
            <span>{f.label}</span>
            {/* Three-way segmented control instead of a dropdown: one click
                per answer, and the current answer is always visible, which
                matters when a triager works through 16 findings per referral. */}
            <span role="radiogroup" aria-label={f.label} style={{ display: 'inline-flex', flexShrink: 0 }}>
              {[
                { v: null, t: 'Unknown' },
                { v: true, t: 'Yes' },
                { v: false, t: 'No' },
              ].map((opt, i) => {
                const selected = values[f.key] === opt.v;
                return (
                  <button
                    key={opt.t}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set(f.key, opt.v)}
                    style={{
                      padding: '2px 8px',
                      fontSize: 12,
                      cursor: 'pointer',
                      border: `1px solid ${selected ? '#0052CC' : COLORS.border}`,
                      marginLeft: i === 0 ? 0 : -1,
                      borderRadius: i === 0 ? '3px 0 0 3px' : i === 2 ? '0 3px 3px 0' : 0,
                      background: selected ? (opt.v === true ? '#0052CC' : opt.v === false ? '#42526E' : '#DFE1E6') : 'white',
                      color: selected && opt.v !== null ? 'white' : '#172B4D',
                      position: 'relative',
                      zIndex: selected ? 1 : 0,
                    }}
                  >
                    {opt.t}
                  </button>
                );
              })}
            </span>
          </div>
        ))}
      </div>

      {errors.length > 0 && (
        <div style={{ color: COLORS.errorText, fontSize: 13, marginTop: 8 }}>
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 10 }}>
        <button style={button(true)} onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save and re-assess'}
        </button>
      </div>
    </div>
  );
}

// --- Main panel -----------------------------------------------------------------------

function App() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmResult, setConfirmResult] = useState(null);

  const load = async () => {
    try {
      const result = await invoke('getTriageAssessment');
      setData(result);
      setLoadError(null);
    } catch (e) {
      console.error('Triage assessment failed', e);
      setLoadError('Could not load the assessment.');
    }
  };

  useEffect(() => {
    load();
    const subscription = events.on('JIRA_ISSUE_CHANGED', load);
    return () => {
      subscription.then((s) => s.unsubscribe());
    };
  }, []);

  const confirm = async () => {
    setConfirming(true);
    try {
      setConfirmResult(await invoke('confirmTriage'));
    } catch (e) {
      setConfirmResult({ ok: false, steps: [{ step: 'confirm', ok: false, detail: 'The request failed.' }] });
    }
    setConfirming(false);
    load();
  };

  if (loadError) return <div style={{ color: COLORS.errorText }}>{loadError}</div>;
  if (!data) return <div>Assessing…</div>;
  if (data.error) return <div style={{ color: COLORS.errorText }}>{data.error}</div>;

  const a = data.assessment;
  const showForm = editing || !data.hasReferralData;

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', fontSize: 14, color: '#172B4D' }}>
      <UrgencyHeader assessment={a} />
      {!data.hasReferralData && (
        <div style={{ ...small, marginTop: 6 }}>No structured referral details have been entered yet, so nothing can be concluded.</div>
      )}

      <Flags assessment={a} />
      <AppliedRules rules={a.rules} />
      <MissingInfo missing={a.missingFields} />

      {showForm ? (
        <ReferralForm
          schema={data.fieldSchema}
          initial={data.referral}
          suggestions={data.suggestions}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      ) : (
        <div style={{ marginTop: 10 }}>
          <button style={button(false)} onClick={() => setEditing(true)}>
            Edit referral details
          </button>
          <button style={button(true)} onClick={confirm} disabled={confirming}>
            {confirming ? 'Confirming…' : 'Confirm triage and record on issue'}
          </button>
        </div>
      )}

      {confirmResult && (
        <div style={box}>
          {confirmResult.steps.map((s) => (
            <div key={s.step} style={{ fontSize: 13, color: s.ok ? '#006644' : COLORS.errorText }}>
              {s.ok ? '✓' : '✗'} {s.detail}
            </div>
          ))}
        </div>
      )}

      {data.lastConfirmed && (
        <div style={{ ...small, marginTop: 8 }}>
          Last confirmed: {URGENCY_STYLE[data.lastConfirmed.urgency]?.text || data.lastConfirmed.urgency} on{' '}
          {new Date(data.lastConfirmed.confirmedAt).toLocaleString()}
        </div>
      )}

      {data.similarReferrals.length > 0 && (
        <div style={box}>
          <div style={sectionTitle}>Similar confirmed referrals</div>
          {data.similarReferrals.map((r) => (
            <div key={r.key} style={{ fontSize: 13, marginTop: 4 }}>
              <a href="#" onClick={(e) => { e.preventDefault(); router.open(r.webUrl); }}>
                {r.key}
              </a>{' '}
              {r.summary} <span style={small}>({URGENCY_STYLE[r.urgency]?.text || r.urgency}; same rules: {r.sharedRules.join(', ')})</span>
            </div>
          ))}
        </div>
      )}

      <RulesSource source={data.rulesSource} />
      <div style={{ ...small, marginTop: 8, fontStyle: 'italic' }}>
        Guideline-based prioritisation suggestion, not a diagnosis. The reviewing clinician makes the final decision.
      </div>
    </div>
  );
}

export default App;
