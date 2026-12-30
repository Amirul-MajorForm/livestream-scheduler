'use client';

import { useState } from 'react';
import { parseDoc, inlineSpans } from '@/lib/planningDoc';

function Inline({ text }: { text: string }) {
  return <>{inlineSpans(text).map((s, i) => s.b ? <strong key={i}>{s.t}</strong> : s.i ? <em key={i}>{s.t}</em> : <span key={i}>{s.t}</span>)}</>;
}

/** "How the scheduler plans a month": read view with an Edit button that turns it into a text editor. */
export default function PlanningDoc({ text, custom, editedNote, action, id = 'planning-doc', title = 'How the scheduler plans a month', intro, inline }: {
  text: string;
  custom: boolean;
  editedNote: string | null;
  action: (f: FormData) => Promise<void>;
  id?: string;
  title?: string;
  /** Shown when the text hasn't been edited. */
  intro?: React.ReactNode;
  /** Sits inside another card instead of being its own. */
  inline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const blocks = parseDoc(text);
  return (
    <div className={inline ? 'rules-doc rules-doc-inline' : 'card rules-doc'} id={id}>
      <div className="doc-head">
        <div>
          {inline ? <h3 style={{ margin: 0 }}>{title}</h3> : <h2 style={{ margin: 0 }}>{title}</h2>}
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            {custom
              ? <>Edited text{editedNote ? ', last saved ' + editedNote : ''}. {inline ? <>Use <em>Reset</em> in the editor to go back to the original.</> : <>Rule changes above don&rsquo;t rewrite this text; use <em>Reset</em> to regenerate it from the current settings.</>}</>
              : intro ?? <>Written from the current settings and updates itself when you change the rules. The logic comes from the original Apps Script (V7).</>}
          </p>
        </div>
        {!editing && <button type="button" onClick={() => setEditing(true)}>Edit text</button>}
      </div>

      {editing ? (
        <form action={action} style={{ marginTop: 12 }}>
          <p className="small muted" style={{ marginTop: 0 }}>
            <strong>## Heading</strong>, <strong>- bullet</strong>, <strong>**bold**</strong>, <strong>*italic*</strong>; leave a blank line between paragraphs.
            This text is the team&rsquo;s written description of the logic. Changing it doesn&rsquo;t change how the scheduler behaves: {inline ? 'use the phone, laptop and room settings below for that, and add anything that needs building to the planner notes.' : 'use the adjustable rules above for that, and add anything that needs building to the planner notes.'}
          </p>
          <textarea name="doc" className="doc-editor" defaultValue={text} autoFocus />
          <div className="row-actions" style={{ marginTop: 8 }}>
            <button type="submit" className="primary" name="op" value="save">Save text</button>
            <button type="button" onClick={() => setEditing(false)}>Cancel</button>
            {custom && <button type="submit" name="op" value="reset" className="danger"
              onClick={e => { if (!confirm(inline ? 'Replace your edited text with the original?' : 'Replace your edited text with the version generated from the current settings?')) e.preventDefault(); }}>
              Reset to {inline ? 'the original text' : 'generated description'}</button>}
          </div>
        </form>
      ) : (
        <div style={{ marginTop: 10 }}>
          {blocks.map((b, i) => b.kind === 'h' ? <h3 key={i}><Inline text={b.text} /></h3>
            : b.kind === 'ul' ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ul>
            : <p key={i}><Inline text={b.text} /></p>)}
        </div>
      )}
    </div>
  );
}
