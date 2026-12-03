import { act, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './app';
import { SettingsProvider } from './helpers/settings';

// Waits for the page's own requests to settle.
async function renderAt(path) {
    await act(async () => {
        render(
            <SettingsProvider>
                <MemoryRouter initialEntries={ [path] }>
                    <App />
                </MemoryRouter>
            </SettingsProvider>
        );
    });
}

beforeEach(() => {
    localStorage.clear();
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ books: [] }) }));
});

test('the site opens on the books', async () => {
    await renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Books');
    expect(screen.getByText('No books yet. Add the first one.')).toBeInTheDocument();
});

test('the old converter address opens a new book', async () => {
    await renderAt('/convert');
    expect(document.querySelector('#bf-pdf')).not.toBeNull();
});

test('the footer shows the installed Booksmith version', async () => {
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ engine: '1.1.0+g1a2b3c4' }) }));
    await renderAt('/');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Uses Booksmith 1.1.0');
});

test('the page is in English, even where Georgian was picked before', async () => {
    localStorage.setItem('lang', 'ka');
    await renderAt('/');
    expect(screen.queryByRole('button', { name: 'ქა' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Books');
    expect(document.documentElement.lang).toBe('en');
});

test('the theme button switches between light and dark', async () => {
    await renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement.getAttribute('data-bs-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement.getAttribute('data-bs-theme')).toBe('light');
});

test('an unknown address shows the not-found page', async () => {
    await renderAt('/nowhere');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Page not found');
});
