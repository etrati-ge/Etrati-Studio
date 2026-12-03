import { useEffect } from 'react';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import Footer from './includes/footer';
import Navbar from './includes/navbar';
import Finished from './pages/finished';
import Home from './pages/home';
import Rights from './pages/rights';
import Reading from './pages/reading';
import Editor from './pages/editor';
import NotFound from './pages/not-found';

function App() {
    const { pathname } = useLocation();

    // A new page starts at the top, as it would on a site without client-side routing.
    useEffect(() => {
        document.documentElement.scrollTop = 0;
    }, [pathname]);

    return (
        <div className="bf">
            <Navbar />
            <main className="bf-main">
                <div className="bf-page" key={ pathname }>
                    <Routes>
                        <Route path="/" element={ <Home /> } />
                        <Route path="/new" element={ <Home adding /> } />
                        <Route path="/finished" element={ <Finished /> } />
                        <Route path="/convert" element={ <Navigate to="/new" replace /> } />
                        <Route path="/convert/:id" element={ <Reading /> } />
                        <Route path="/convert/:id/rights" element={ <Rights /> } />
                        <Route path="/convert/:id/edit" element={ <Editor /> } />
                        <Route path="*" element={ <NotFound /> } />
                    </Routes>
                </div>
            </main>
            {/* The editor fills the window; the footer would only push it up. */}
            { !pathname.endsWith('/edit') && <Footer /> }
        </div>
    );
}

export default App;
