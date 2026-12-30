import * as React from 'react';
import { clearFilter, updateFilter } from '../controller';
import { IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { refLabel } from './menus';

/** Conditions that limit the graph to some commits of the whole history. */
export const FilterBar: React.FC = () => {
  const filter = useGraphStore((s) => s.filter);
  const branches = useGraphStore((s) => s.repoState?.branches);
  const text = (name: 'author' | 'from' | 'to', label: string, placeholder: string, list?: string) => (
    <label>
      {label}
      <input
        type="text"
        className="input"
        value={filter[name]}
        placeholder={placeholder}
        list={list}
        spellCheck={false}
        onChange={(e) => updateFilter({ [name]: e.target.value })}
      />
    </label>
  );
  const day = (name: 'since' | 'until', label: string) => (
    <label>
      {label}
      <input type="date" className="input" value={filter[name]} onChange={(e) => updateFilter({ [name]: e.target.value }, true)} />
    </label>
  );
  const check = (name: 'noMerges' | 'onlyLabelled', label: string, title: string) => (
    <label className="check" title={title}>
      <input type="checkbox" checked={filter[name]} onChange={(e) => updateFilter({ [name]: e.target.checked }, true)} />
      {label}
    </label>
  );
  return (
    <div className="filter-bar" role="region" aria-label="Filter commits">
      {text('author', 'Author', 'Name or email')}
      {day('since', 'From')}
      {day('until', 'To')}
      {text('to', 'Commits in', 'Branch or tag', 'filter-refs')}
      {text('from', 'but not in', 'Branch or tag', 'filter-refs')}
      <datalist id="filter-refs">
        {branches?.map((b) => <option key={b.fullName} value={refLabel(b)} />)}
      </datalist>
      {check('noMerges', 'No merges', 'Leave out merge commits')}
      {check('onlyLabelled', 'Only labelled', 'Only commits with a branch or tag')}
      <button className="button" onClick={clearFilter}>
        Clear
      </button>
      <IconButton icon="close" label="Hide (the filter stays active)" onClick={() => useGraphStore.setState({ showFilter: false })} />
    </div>
  );
};
