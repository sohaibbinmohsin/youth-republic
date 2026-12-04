"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { type AutocompleteItem, searchSimilarItems } from "@/lib/formDatasets";

export interface AutocompleteInputProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  /** Called when the user explicitly selects an item from the list (or exact-matches on blur in strict mode). */
  onSelectItem?: (item: AutocompleteItem) => void;
  placeholder?: string;
  dataset: AutocompleteItem[];
  /** Optional custom search function (e.g. `pak-geodata`'s `searchInstitutions`). */
  searchFn?: (query: string, limit: number) => AutocompleteItem[];
  required?: boolean;
  maxResults?: number;
  /**
   * When true, arbitrary free-text input is not considered a valid selection.
   * On blur, exact case-insensitive label matches (or unique exact alias matches)
   * are normalized to their canonical label; non-matching text triggers `onInvalidBlur` if provided.
   */
  strict?: boolean;
  onInvalidBlur?: (currentValue: string) => void;
  /** Show top items from dataset when focused with an empty query. */
  showDefaultSuggestions?: boolean;
  /** Message shown in the dropdown when a query has no matching items. */
  emptyMessage?: string;
  /** When provided, renders a selectable "Other" option at the bottom of the dropdown. */
  otherOptionLabel?: string;
  otherOptionSublabel?: string;
  onSelectOther?: (typedQuery: string) => void;
  hasError?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
}

export function AutocompleteInput({
  id,
  name,
  value,
  onChange,
  onSelectItem,
  placeholder,
  dataset,
  searchFn,
  required = false,
  maxResults = 8,
  strict = false,
  onInvalidBlur,
  showDefaultSuggestions = false,
  emptyMessage = "No matching options found",
  otherOptionLabel,
  otherOptionSublabel,
  onSelectOther,
  hasError = false,
  readOnly = false,
  disabled = false,
}: AutocompleteInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const hasOtherOption = Boolean(otherOptionLabel && onSelectOther);

  const suggestions = useMemo(() => {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return searchFn ? searchFn(trimmed, maxResults) : searchSimilarItems(trimmed, dataset, maxResults);
    }
    if (showDefaultSuggestions) {
      return dataset.slice(0, maxResults);
    }
    return [];
  }, [value, dataset, searchFn, maxResults, showDefaultSuggestions]);

  // Total keyboard-navigable rows: dataset matches + optional "Other" option.
  const totalOptions = suggestions.length + (hasOtherOption ? 1 : 0);

  // Whether the dropdown menu has something meaningful to show when open.
  const showEmptyNotice = (strict || hasOtherOption) && value.trim().length > 0 && suggestions.length === 0;
  const shouldShowMenu = isOpen && !readOnly && !disabled && (suggestions.length > 0 || showEmptyNotice || hasOtherOption);

  function commitBlurCheck(currentVal: string) {
    if (!strict) return;
    const trimmed = currentVal.trim();
    if (!trimmed) return;
    const lowered = trimmed.toLowerCase();
    const exactMatch = dataset.find((item) => item.label.toLowerCase() === lowered);
    if (exactMatch) {
      if (exactMatch.label !== currentVal) {
        onChange(exactMatch.label);
      }
      onSelectItem?.(exactMatch);
      return;
    }

    // If the typed value is an exact alias for a single unique item (e.g. "SMIU", "LUMS", "PAF Chapter"), normalize it.
    const aliasMatches = dataset.filter((item) =>
      item.aliases?.some((a) => a.toLowerCase() === lowered),
    );
    if (aliasMatches.length === 1) {
      const aliasMatch = aliasMatches[0];
      if (aliasMatch.label !== currentVal) {
        onChange(aliasMatch.label);
      }
      onSelectItem?.(aliasMatch);
    } else {
      onInvalidBlur?.(currentVal);
    }
  }

  // Handle outside click to dismiss dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        if (isOpen) {
          setIsOpen(false);
          setActiveIndex(-1);
          commitBlurCheck(value);
        }
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, value, strict, dataset]);

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    onChange(val);
    setIsOpen(true);
    setActiveIndex(-1);
  }

  function handleSelect(item: AutocompleteItem) {
    onChange(item.label);
    onSelectItem?.(item);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleSelectOtherClick() {
    const typed = value.trim();
    setIsOpen(false);
    setActiveIndex(-1);
    onSelectOther?.(typed);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || totalOptions === 0) {
      if (e.key === "ArrowDown" && totalOptions > 0) {
        setIsOpen(true);
        setActiveIndex(0);
        e.preventDefault();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev < totalOptions - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : totalOptions - 1));
    } else if (e.key === "Enter") {
      if (activeIndex >= 0 && activeIndex < suggestions.length) {
        e.preventDefault();
        handleSelect(suggestions[activeIndex]);
      } else if (hasOtherOption && activeIndex === suggestions.length) {
        e.preventDefault();
        handleSelectOtherClick();
      } else if (strict && suggestions.length === 1) {
        // Convenience: pressing Enter when there is a single clear match selects it.
        e.preventDefault();
        handleSelect(suggestions[0]);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    } else if (e.key === "Tab") {
      setIsOpen(false);
      setActiveIndex(-1);
      commitBlurCheck(value);
    }
  }

  return (
    <div className="autocomplete-wrap" ref={containerRef}>
      <input
        ref={inputRef}
        id={id}
        name={name || id}
        type="text"
        required={required}
        readOnly={readOnly}
        disabled={disabled}
        value={value}
        onChange={handleInputChange}
        onFocus={() => {
          if (readOnly || disabled) return;
          if (suggestions.length > 0 || showDefaultSuggestions || hasOtherOption) {
            setIsOpen(true);
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={`autocomplete-input${hasError ? " input-error" : ""}`}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shouldShowMenu}
        aria-controls={shouldShowMenu ? `${id}-suggestions` : undefined}
      />

      {shouldShowMenu && (
        <ul className="autocomplete-menu" role="listbox" id={`${id}-suggestions`}>
          {suggestions.map((item, idx) => {
            const isHighlighted = idx === activeIndex;
            return (
              <li
                key={item.id + idx}
                role="option"
                aria-selected={isHighlighted}
                className={`autocomplete-item ${isHighlighted ? "highlighted" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault(); // Prevent blur before click fires
                  handleSelect(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
              >
                <div className="autocomplete-item__main">{item.label}</div>
                {item.secondary && (
                  <div className="autocomplete-item__sub">{item.secondary}</div>
                )}
              </li>
            );
          })}

          {showEmptyNotice && (
            <li className="autocomplete-empty" role="presentation">
              {emptyMessage}
            </li>
          )}

          {hasOtherOption && (
            <li
              key="__other__"
              role="option"
              aria-selected={activeIndex === suggestions.length}
              className={`autocomplete-item autocomplete-item--other ${
                activeIndex === suggestions.length ? "highlighted" : ""
              }`}
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelectOtherClick();
              }}
              onMouseEnter={() => setActiveIndex(suggestions.length)}
            >
              <div className="autocomplete-item__main">{otherOptionLabel}</div>
              {otherOptionSublabel && (
                <div className="autocomplete-item__sub">{otherOptionSublabel}</div>
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
