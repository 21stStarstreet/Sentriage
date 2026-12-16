import React, { useEffect, useState } from 'react';
import { events, invoke } from '@forge/bridge';

const URGENCY_LABEL = {
  high: { text: 'High urgency', color: '#DE350B' },
  medium: { text: 'Medium urgency', color: '#FF8B00' },
  low: { text: 'Low urgency', color: '#00875A' },
};

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = async () => {
    try {
      const result = await invoke('getTriageAssessment');
      setData(result);
      setError(null);
    } catch (e) {
      console.error('Triage assessment failed', e);
      setError('Could not load the assessment.');
    }
  };

  useEffect(() => {
    load();
    const subscription = events.on('JIRA_ISSUE_CHANGED', load);
    return () => {
      subscription.then((s) => s.unsubscribe());
    };
  }, []);

  if (error) {
    return <div style={{ color: '#DE350B' }}>{error}</div>;
  }
  if (!data) {
    return <div>Assessing…</div>;
  }
  if (data.error) {
    return <div style={{ color: '#DE350B' }}>{data.error}</div>;
  }

  const urgency = URGENCY_LABEL[data.urgency] || URGENCY_LABEL.medium;
  const relatedReferrals = data.relatedReferrals || [];

  return (
    <div style={{ fontFamily: 'sans-serif', fontSize: 14 }}>
      <div
        style={{
          display: 'inline-block',
          padding: '4px 10px',
          borderRadius: 4,
          color: 'white',
          background: urgency.color,
          fontWeight: 600,
          marginBottom: 10,
        }}
      >
        {urgency.text}
      </div>

      {data.conflict && (
        <div style={{ background: '#FFF0B3', padding: 8, borderRadius: 4, marginBottom: 10 }}>
          ⚠️ Guidelines disagree on this — you can see both below.
        </div>
      )}

      {data.note && (
        <div style={{ color: '#6B778C', marginBottom: 10 }}>{data.note}</div>
      )}

      <div>
        <strong>Guideline sources:</strong>
        {data.guidelineMatches.length === 0 && <div>— none found —</div>}
        {data.guidelineMatches.map((m, i) => (
          <div
            key={i}
            style={{
              border: '1px solid #DFE1E6',
              borderRadius: 4,
              padding: 8,
              marginTop: 6,
            }}
          >
            <div style={{ fontWeight: 600 }}>
              {m.space ? `[${m.space}] ` : ''}
              {m.title}
            </div>
            <div style={{ color: '#6B778C', fontSize: 13 }}>{m.excerpt}…</div>
          </div>
        ))}
      </div>

      {relatedReferrals.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <strong>Related past referrals:</strong>
          {relatedReferrals.map((r) => (
            <div key={r.key} style={{ marginTop: 4 }}>
              <a href={r.webUrl} target="_blank" rel="noreferrer">
                {r.key}
              </a>{' '}
              — {r.summary}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
