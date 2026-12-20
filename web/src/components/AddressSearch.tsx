import { useState, type FormEvent } from 'react';

interface Props {
  onSearch: (query: string) => void;
  busy: boolean;
  error: string | null;
}

export default function AddressSearch({ onSearch, busy, error }: Props) {
  const [query, setQuery] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q && !busy) onSearch(q);
  }

  return (
    <form className="address-search" onSubmit={submit}>
      <div className="address-search__row">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="단지 주소를 입력하세요 (예: 서울 송파구 올림픽로 393)"
          aria-label="주소"
        />
        <button type="submit" disabled={busy || query.trim() === ''}>
          {busy ? '검색 중…' : '검색'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
