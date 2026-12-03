import { Link, NavLink, useLocation } from 'react-router-dom';
import { useSettings } from '../helpers/settings';
import { Moon, Plus, Sun } from './icons';

function Navbar() {
    const { t, theme, toggleTheme } = useSettings();
    const dark = theme === 'dark';
    // New book opens inside In progress
    const adding = useLocation().pathname === '/new';

    return (
        <header className="bf-navbar">
            <nav className="bf-navbar-inner" aria-label="Main">
                <Link to="/" className="bf-brand">
                    <span className="bf-initial bf-brand-mark" aria-hidden="true">Ⴄ</span>
                    <span className="bf-brand-name">Etrati <span className="bf-brand-studio">Studio</span></span>
                </Link>
                <div className="bf-sections">
                    <NavLink to="/" end className={ ({ isActive }) => (isActive || adding ? 'on' : '') }>{ t.nav.inProgress }</NavLink>
                    <NavLink to="/finished" className={ ({ isActive }) => (isActive ? 'on' : '') }>{ t.nav.finished }</NavLink>
                </div>
                <span className="ms-auto" />
                <button type="button" className="bf-icon-btn" aria-label={ dark ? t.nav.toLight : t.nav.toDark } onClick={ toggleTheme }>
                    { dark ? <Sun size={ 18 } /> : <Moon size={ 18 } /> }
                </button>
                <Link to="/new" className="btn btn-ink bf-new">
                    <Plus size={ 18 } />
                    <span className="bf-new-label">{ t.nav.newBook }</span>
                </Link>
            </nav>
        </header>
    );
}

export default Navbar;
