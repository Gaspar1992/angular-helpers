import { describe, expect, it, vi } from 'vitest';
import { type ComboboxKeydownOptions, handleComboboxKeydown } from './combobox-keyboard';

function createKeyEvent(key: string): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
}

function createCallbacks() {
  return {
    onOpen: vi.fn(),
    onHighlightChange: vi.fn(),
    onSelect: vi.fn(),
    onDismiss: vi.fn(),
  };
}

describe('handleComboboxKeydown', () => {
  describe('when closed', () => {
    it.each(['ArrowDown', 'ArrowUp', 'Enter', ' '])(
      'opens and prevents default on %s by default',
      (key) => {
        const callbacks = createCallbacks();
        const event = createKeyEvent(key);

        handleComboboxKeydown(event, {
          isOpen: false,
          optionCount: 3,
          highlightedIndex: 0,
          ...callbacks,
        });

        expect(event.defaultPrevented).toBe(true);
        expect(callbacks.onOpen).toHaveBeenCalledOnce();
        expect(callbacks.onHighlightChange).not.toHaveBeenCalled();
        expect(callbacks.onSelect).not.toHaveBeenCalled();
        expect(callbacks.onDismiss).not.toHaveBeenCalled();
      },
    );

    it('does not open on ArrowUp when openOnArrowUp is false', () => {
      const callbacks = createCallbacks();
      const event = createKeyEvent('ArrowUp');

      handleComboboxKeydown(event, {
        isOpen: false,
        optionCount: 3,
        highlightedIndex: 0,
        openOnArrowUp: false,
        ...callbacks,
      });

      expect(event.defaultPrevented).toBe(false);
      expect(callbacks.onOpen).not.toHaveBeenCalled();
    });

    it.each(['Escape', 'Tab', 'Home', 'End', 'a'])('ignores %s when closed', (key) => {
      const callbacks = createCallbacks();
      const event = createKeyEvent(key);

      handleComboboxKeydown(event, {
        isOpen: false,
        optionCount: 3,
        highlightedIndex: 0,
        ...callbacks,
      });

      expect(event.defaultPrevented).toBe(false);
      expect(callbacks.onOpen).not.toHaveBeenCalled();
      expect(callbacks.onDismiss).not.toHaveBeenCalled();
    });
  });

  describe('when open', () => {
    it('wraps ArrowDown and ArrowUp modularly', () => {
      const callbacks = createCallbacks();

      // ArrowDown from 0 -> 1
      const downFromFirst = createKeyEvent('ArrowDown');
      handleComboboxKeydown(downFromFirst, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 0,
        ...callbacks,
      });
      expect(downFromFirst.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(1);

      // ArrowDown from last (2) -> wraps to 0
      const downFromLast = createKeyEvent('ArrowDown');
      handleComboboxKeydown(downFromLast, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 2,
        ...callbacks,
      });
      expect(downFromLast.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(0);

      // ArrowUp from first (0) -> wraps to 2
      const upFromFirst = createKeyEvent('ArrowUp');
      handleComboboxKeydown(upFromFirst, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 0,
        ...callbacks,
      });
      expect(upFromFirst.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(2);

      // ArrowUp from 2 -> 1
      const upFromLast = createKeyEvent('ArrowUp');
      handleComboboxKeydown(upFromLast, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 2,
        ...callbacks,
      });
      expect(upFromLast.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(1);
    });

    it('recovers safely from out-of-bounds highlightedIndex on ArrowDown and ArrowUp', () => {
      const callbacks = createCallbacks();

      handleComboboxKeydown(createKeyEvent('ArrowDown'), {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: -1,
        ...callbacks,
      });
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(0);

      handleComboboxKeydown(createKeyEvent('ArrowUp'), {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 99,
        ...callbacks,
      });
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(2);
    });

    it('jumps to first and last option on Home and End', () => {
      const callbacks = createCallbacks();

      const homeEvent = createKeyEvent('Home');
      handleComboboxKeydown(homeEvent, {
        isOpen: true,
        optionCount: 4,
        highlightedIndex: 2,
        ...callbacks,
      });
      expect(homeEvent.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(0);

      const endEvent = createKeyEvent('End');
      handleComboboxKeydown(endEvent, {
        isOpen: true,
        optionCount: 4,
        highlightedIndex: 1,
        ...callbacks,
      });
      expect(endEvent.defaultPrevented).toBe(true);
      expect(callbacks.onHighlightChange).toHaveBeenLastCalledWith(3);
    });

    it.each(['Enter', ' '])('selects the highlighted option on %s', (key) => {
      const callbacks = createCallbacks();
      const event = createKeyEvent(key);

      handleComboboxKeydown(event, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 1,
        ...callbacks,
      });

      expect(event.defaultPrevented).toBe(true);
      expect(callbacks.onSelect).toHaveBeenCalledWith(1);
    });

    it('does not select when highlightedIndex is out of bounds', () => {
      const callbacks = createCallbacks();
      const event = createKeyEvent('Enter');

      handleComboboxKeydown(event, {
        isOpen: true,
        optionCount: 2,
        highlightedIndex: 5,
        ...callbacks,
      });

      expect(event.defaultPrevented).toBe(true);
      expect(callbacks.onSelect).not.toHaveBeenCalled();
    });

    it('forwards Escape and Tab to onDismiss without blocking default behavior', () => {
      const callbacks = createCallbacks();

      const escEvent = createKeyEvent('Escape');
      handleComboboxKeydown(escEvent, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 0,
        ...callbacks,
      });
      expect(callbacks.onDismiss).toHaveBeenCalledWith(escEvent);
      expect(escEvent.defaultPrevented).toBe(false);

      const tabEvent = createKeyEvent('Tab');
      handleComboboxKeydown(tabEvent, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 0,
        ...callbacks,
      });
      expect(callbacks.onDismiss).toHaveBeenCalledWith(tabEvent);
      expect(tabEvent.defaultPrevented).toBe(false);
    });

    it('handles empty option lists safely while still forwarding Escape and Tab', () => {
      const callbacks = createCallbacks();
      const base: Omit<ComboboxKeydownOptions, 'onDismiss'> = {
        isOpen: true,
        optionCount: 0,
        highlightedIndex: 0,
        onOpen: callbacks.onOpen,
        onHighlightChange: callbacks.onHighlightChange,
        onSelect: callbacks.onSelect,
      };

      for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ']) {
        const event = createKeyEvent(key);
        handleComboboxKeydown(event, { ...base, onDismiss: callbacks.onDismiss });
        expect(event.defaultPrevented).toBe(true);
      }

      expect(callbacks.onHighlightChange).not.toHaveBeenCalled();
      expect(callbacks.onSelect).not.toHaveBeenCalled();

      const escEvent = createKeyEvent('Escape');
      handleComboboxKeydown(escEvent, { ...base, onDismiss: callbacks.onDismiss });
      expect(callbacks.onDismiss).toHaveBeenCalledWith(escEvent);

      const tabEvent = createKeyEvent('Tab');
      handleComboboxKeydown(tabEvent, { ...base, onDismiss: callbacks.onDismiss });
      expect(callbacks.onDismiss).toHaveBeenCalledWith(tabEvent);
    });

    it('ignores unrelated keys when open', () => {
      const callbacks = createCallbacks();
      const event = createKeyEvent('ArrowRight');

      handleComboboxKeydown(event, {
        isOpen: true,
        optionCount: 3,
        highlightedIndex: 1,
        ...callbacks,
      });

      expect(event.defaultPrevented).toBe(false);
      expect(callbacks.onOpen).not.toHaveBeenCalled();
      expect(callbacks.onHighlightChange).not.toHaveBeenCalled();
      expect(callbacks.onSelect).not.toHaveBeenCalled();
      expect(callbacks.onDismiss).not.toHaveBeenCalled();
    });
  });
});
