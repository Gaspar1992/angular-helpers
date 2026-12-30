export interface ComboboxKeydownOptions {
  readonly isOpen: boolean;
  readonly optionCount: number;
  readonly highlightedIndex: number;
  readonly openOnArrowUp?: boolean;
  readonly onOpen: () => void;
  readonly onHighlightChange: (index: number) => void;
  readonly onSelect: (index: number) => void;
  readonly onDismiss?: (event: KeyboardEvent) => void;
}

/**
 * Handles WAI-ARIA combobox-with-listbox keyboard interaction where DOM focus
 * stays on the `role="combobox"` trigger and the active option is tracked via
 * `aria-activedescendant`.
 */
export function handleComboboxKeydown(event: KeyboardEvent, options: ComboboxKeydownOptions): void {
  const { isOpen, optionCount, highlightedIndex, openOnArrowUp = true } = options;

  if (!isOpen) {
    if (
      event.key === 'ArrowDown' ||
      (openOnArrowUp && event.key === 'ArrowUp') ||
      event.key === ' ' ||
      event.key === 'Enter'
    ) {
      event.preventDefault();
      options.onOpen();
    }
    return;
  }

  switch (event.key) {
    case 'ArrowDown': {
      event.preventDefault();
      if (optionCount <= 0) {
        return;
      }
      const nextIndex =
        highlightedIndex >= 0 && highlightedIndex < optionCount
          ? (highlightedIndex + 1) % optionCount
          : 0;
      options.onHighlightChange(nextIndex);
      break;
    }
    case 'ArrowUp': {
      event.preventDefault();
      if (optionCount <= 0) {
        return;
      }
      const prevIndex =
        highlightedIndex >= 0 && highlightedIndex < optionCount
          ? (highlightedIndex - 1 + optionCount) % optionCount
          : optionCount - 1;
      options.onHighlightChange(prevIndex);
      break;
    }
    case 'Home': {
      event.preventDefault();
      if (optionCount <= 0) {
        return;
      }
      options.onHighlightChange(0);
      break;
    }
    case 'End': {
      event.preventDefault();
      if (optionCount <= 0) {
        return;
      }
      options.onHighlightChange(optionCount - 1);
      break;
    }
    case 'Enter':
    case ' ': {
      event.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < optionCount) {
        options.onSelect(highlightedIndex);
      }
      break;
    }
    case 'Escape':
    case 'Tab': {
      options.onDismiss?.(event);
      break;
    }
  }
}
