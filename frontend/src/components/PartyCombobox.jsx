import { Check, ChevronDown, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Input } from './ui/Input';

/**
 * Searchable text combobox for selecting an existing client/vendor or typing a new name.
 */
export default function PartyCombobox({
  id,
  items = [],
  selectedId = '',
  inputValue = '',
  onInputChange,
  onSelect,
  placeholder = 'Type to search or enter a new name...',
  entityLabel = 'client',
  required = false,
  allowCustomText = false,
  allowCreate = true
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredItems = useMemo(() => {
    const query = inputValue.trim().toLowerCase();
    if (!query) return items;

    const startsWith = [];
    const contains = [];
    for (const item of items) {
      const name = (item.name || '').toLowerCase();
      const company = (item.company_name || '').toLowerCase();
      const gst = (item.gst_number || '').toLowerCase();
      if (name.startsWith(query) || company.startsWith(query) || gst.startsWith(query)) {
        startsWith.push(item);
      } else if (name.includes(query) || company.includes(query) || gst.includes(query)) {
        contains.push(item);
      }
    }
    return [...startsWith, ...contains];
  }, [items, inputValue]);

  const handleSelectItem = (item) => {
    onSelect(item);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev + 1) % filteredItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev <= 0 ? filteredItems.length - 1 : prev - 1));
      }
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && highlightedIndex < filteredItems.length) {
      e.preventDefault();
      handleSelectItem(filteredItems[highlightedIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const trimmedInput = inputValue.trim();

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          autoComplete="off"
          required={required}
          placeholder={placeholder}
          className="pr-8"
          value={inputValue}
          onFocus={() => setIsOpen(true)}
          onChange={e => {
            onInputChange(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Toggle ${entityLabel} list`}
          onClick={() => setIsOpen(prev => !prev)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-card shadow-lg max-h-56 overflow-y-auto py-1">
          {filteredItems.length > 0 ? (
            filteredItems.map((item, index) => {
              const isSelected = item.id === selectedId;
              const isHighlighted = index === highlightedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectItem(item);
                  }}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  className={`w-full px-3 py-2 text-left text-sm flex items-center justify-between gap-2 transition-colors ${
                    isHighlighted ? 'bg-muted' : 'hover:bg-muted/60'
                  } ${isSelected ? 'font-medium text-primary' : 'text-foreground'}`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{item.name}</div>
                    {(item.company_name || item.gst_number) && (
                      <div className="text-xs text-muted-foreground truncate">
                        {[item.company_name, item.gst_number ? `GST: ${item.gst_number}` : null].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  {isSelected && <Check size={15} className="shrink-0 text-primary" />}
                </button>
              );
            })
          ) : trimmedInput ? (
            allowCustomText ? (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectItem({ id: trimmedInput, name: trimmedInput });
                }}
                className="w-full px-3 py-2 text-left text-xs text-muted-foreground hover:bg-muted/60 flex items-center gap-2"
              >
                <span>
                  Use <strong className="text-foreground">"{trimmedInput}"</strong>
                </span>
              </button>
            ) : allowCreate ? (
              <div className="px-3 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                <UserPlus size={14} className="shrink-0 text-primary" />
                <span>
                  No existing {entityLabel} found for <strong className="text-foreground">"{trimmedInput}"</strong>. Save entry to create a new {entityLabel}.
                </span>
              </div>
            ) : (
              <div className="px-3 py-2.5 text-xs text-muted-foreground">
                No matching {entityLabel} found for <strong className="text-foreground">"{trimmedInput}"</strong>.
              </div>
            )
          ) : (
            <div className="px-3 py-2.5 text-xs text-muted-foreground">
              {allowCustomText
                ? `Type to enter a custom ${entityLabel}.`
                : allowCreate
                  ? `No ${entityLabel}s yet — type a name and save to create one.`
                  : `No ${entityLabel}s found.`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
