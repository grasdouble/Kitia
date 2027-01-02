import { HeadContent, Link, Outlet, Scripts } from '@tanstack/react-router';
import React from 'react';

import { Footer } from './components/core/Footer';
import { Header } from './components/core/Header';

export function App() {
  return (
    <>
      <HeadContent />
      <Scripts />
      <Link className="skip-link" to="." hash="main" aria-label="Skip to main content">
        Skip to content
      </Link>
      <Header />
      <Outlet />
      <Footer />
    </>
  );
}
