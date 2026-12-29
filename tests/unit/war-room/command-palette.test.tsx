import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CommandPalette } from '@/components/war-room/CommandPalette';

const mockPush = vi.fn();
const mockSetTheme = vi.fn();
const mockOnTogglePulse = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock('@/components/shared/ThemeProvider', () => ({
  useTheme: () => ({
    theme: 'dark',
    resolvedTheme: 'dark',
    setTheme: mockSetTheme,
  }),
}));

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';

function CommandPaletteHarness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <div>
      <input aria-label="Test input" />
      <textarea aria-label="Test textarea" />
      <select aria-label="Test select">
        <option value="a">A</option>
      </select>
      <div contentEditable="true" data-testid="editable-div" />
      <CommandPalette
        squadId={SQUAD_ID}
        open={open}
        onOpenChange={setOpen}
        onTogglePulse={mockOnTogglePulse}
      />
    </div>
  );
}

describe('CommandPalette (Cmd+K & G navigation chords)', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    Element.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens and closes with Cmd+K and Ctrl+K and renders quick actions', () => {
    render(<CommandPaletteHarness />);

    expect(screen.queryByPlaceholderText(/Type a command/i)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByPlaceholderText(/Type a command/i)).toBeInTheDocument();
    expect(screen.getByText('Post Job Opportunity')).toBeInTheDocument();
    expect(screen.getByText('Propose Mock Interview')).toBeInTheDocument();
    expect(screen.getByText('Add Interview Question')).toBeInTheDocument();
    expect(screen.getByText('Upload Resume')).toBeInTheDocument();
    expect(screen.getByText('Toggle Theme')).toBeInTheDocument();
    expect(screen.getByText('Toggle Squad Pulse')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.queryByPlaceholderText(/Type a command/i)).not.toBeInTheDocument();
  });

  it('navigates to ?action=new deep links and invokes theme/pulse actions from palette', () => {
    render(<CommandPaletteHarness initialOpen={true} />);

    fireEvent.click(screen.getByText('Post Job Opportunity'));
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD_ID}/jobs?action=new`);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByText('Toggle Theme'));
    expect(mockSetTheme).toHaveBeenCalledWith('light');

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByText('Toggle Squad Pulse'));
    expect(mockOnTogglePulse).toHaveBeenCalledTimes(1);
  });

  it('supports G J, G M, G Q, G R chords within 1s and expires after 1s', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-01T12:00:00Z'));

    render(<CommandPaletteHarness />);

    fireEvent.keyDown(window, { key: 'g' });
    vi.advanceTimersByTime(300);
    fireEvent.keyDown(window, { key: 'j' });
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD_ID}/jobs`);

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'm' });
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD_ID}/mocks`);

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'q' });
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD_ID}/questions`);

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'r' });
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD_ID}/roster`);

    mockPush.mockClear();
    fireEvent.keyDown(window, { key: 'g' });
    vi.advanceTimersByTime(1100);
    fireEvent.keyDown(window, { key: 'j' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('ignores G chords when focus is inside input, textarea, select, or contenteditable', () => {
    render(<CommandPaletteHarness />);

    const input = screen.getByLabelText('Test input');
    input.focus();
    fireEvent.keyDown(input, { key: 'g' });
    fireEvent.keyDown(input, { key: 'j' });

    const textarea = screen.getByLabelText('Test textarea');
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'g' });
    fireEvent.keyDown(textarea, { key: 'm' });

    const select = screen.getByLabelText('Test select');
    select.focus();
    fireEvent.keyDown(select, { key: 'g' });
    fireEvent.keyDown(select, { key: 'q' });

    const editable = screen.getByTestId('editable-div');
    fireEvent.keyDown(editable, { key: 'g' });
    fireEvent.keyDown(editable, { key: 'r' });

    expect(mockPush).not.toHaveBeenCalled();
  });
});
