import * as React from 'react';
import { useEffect, useRef } from 'react';
import type { DialogField } from '../../shared/messages';
import { answerDialog, setDialogValue } from '../controller';
import { useGraphStore, type OpenDialog } from '../store/graphStore';

const MAX_LISTED = 500;

/** Shows the dialog the extension has asked for. */
export const DialogView: React.FC = () => {
  const dialog = useGraphStore((s) => s.dialog);
  return dialog && <Form key={dialog.id} dialog={dialog} />;
};

const Form: React.FC<{ dialog: OpenDialog }> = ({ dialog }) => {
  const { spec, state, values } = dialog;
  const ref = useRef<HTMLFormElement>(null);
  const fields = spec.fields.filter((f) => !f.when || f.when.is.includes(values[f.when.name]));

  useEffect(() => {
    const previous = document.activeElement;
    const first = ref.current!.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=radio]), input:checked, button.primary');
    first?.focus();
    if (first instanceof HTMLInputElement && first.type === 'text') first.select();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      answerDialog(false);
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      ref.current!.requestSubmit();
    } else if (e.key === 'Tab') {
      // Keep the focus inside the dialog.
      const focusable = Array.from(ref.current!.querySelectorAll<HTMLElement>('input, select, textarea, button')).filter((el) => !(el as HTMLButtonElement).disabled);
      const last = focusable[focusable.length - 1];
      if (document.activeElement === (e.shiftKey ? focusable[0] : last)) {
        e.preventDefault();
        (e.shiftKey ? last : focusable[0]).focus();
      }
    }
  };

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal aria-labelledby="dialog-title">
        <form
          ref={ref}
          onKeyDown={onKeyDown}
          onSubmit={(e) => {
            e.preventDefault();
            answerDialog(true);
          }}
        >
          <h2 id="dialog-title">{spec.title}</h2>
          <div className="dialog-body">
            {fields.map((field) => (
              <Field key={field.name} field={field} value={values[field.name]} />
            ))}
            {state.list && state.list.length > 0 && (
              <div className="dialog-list" tabIndex={0} aria-label="Affected files">
                {state.list.slice(0, MAX_LISTED).map((name) => (
                  <div key={name}>{name}</div>
                ))}
                {state.list.length > MAX_LISTED && <div className="muted">… and {state.list.length - MAX_LISTED} more</div>}
              </div>
            )}
            {state.error && (
              <div role="alert" className="note error">
                {state.error}
              </div>
            )}
            {state.warning && (
              <div role="alert" className="note warning">
                {state.warning}
              </div>
            )}
            {state.command && (
              <code className="command" title="The Git command that will run">
                {state.command}
              </code>
            )}
          </div>
          <div className="dialog-buttons">
            <button type="button" className="button" onClick={() => answerDialog(false)}>
              Cancel
            </button>
            <button type="submit" className={`button primary ${state.warning ? 'danger' : ''}`} disabled={state.error !== undefined}>
              {spec.action}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const Field: React.FC<{ field: DialogField; value: string | boolean }> = ({ field, value }) => {
  const { name, label, hint } = field;
  const set = (next: string | boolean) => setDialogValue(name, next);

  switch (field.kind) {
    case 'check':
      return (
        <label className="check">
          <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} />
          <span>
            {label}
            {hint && <span className="hint">{hint}</span>}
          </span>
        </label>
      );
    case 'radio':
      return (
        <fieldset>
          <legend>{label}</legend>
          {field.options.map((option) => (
            <label key={option.value} className="check">
              <input type="radio" name={name} checked={value === option.value} onChange={() => set(option.value)} />
              <span>
                {option.label}
                {option.hint && <span className="hint">{option.hint}</span>}
              </span>
            </label>
          ))}
        </fieldset>
      );
    case 'select':
      return (
        <label className="field">
          {label}
          <select className="input" value={value as string} onChange={(e) => set(e.target.value)}>
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {hint && <span className="hint">{hint}</span>}
        </label>
      );
    case 'text': {
      const common = {
        className: 'input',
        value: value as string,
        placeholder: field.placeholder,
        spellCheck: !!field.multiline,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(e.target.value),
      };
      return (
        <label className="field">
          {label}
          {field.multiline ? <textarea rows={3} {...common} /> : <input type="text" {...common} />}
          {hint && <span className="hint">{hint}</span>}
        </label>
      );
    }
  }
};
