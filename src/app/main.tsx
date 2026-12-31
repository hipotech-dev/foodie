import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import '@fontsource/schibsted-grotesk/latin-400.css';
import '@fontsource/schibsted-grotesk/latin-500.css';
import '../styles/index.css';
import { Layout } from '../components/layout/Layout';
import { Empty, Loading } from '../components/ui';
import Home from '../pages/Home/Home';

const page = (load: () => Promise<{ default: React.ComponentType }>) => {
  const C = lazy(load);
  return <Suspense fallback={<Loading />}><C /></Suspense>;
};
const router = createBrowserRouter([
  { path: '/admin', element: page(() => import('../pages/Admin/Admin')) },
  { element: <Layout />, children: [
    { path: '/', element: <Home /> },
    { path: '/menu', element: page(() => import('../pages/Menu/Menu')) },
    { path: '/meal/:id', element: page(() => import('../pages/PlateSelection/PlateSelection')) },
    { path: '/meal/:id/customise', element: page(() => import('../pages/Customization/Customization')) },
    { path: '/packing/:lineId', element: page(() => import('../pages/Cart/Packing')) },
    { path: '/added/:lineId', element: page(() => import('../pages/Cart/Added')) },
    { path: '/bag', element: page(() => import('../pages/Cart/Cart')) },
    { path: '/checkout', element: page(() => import('../pages/Checkout/Checkout')) },
    { path: '/order/:id', element: page(() => import('../pages/OrderTracking/OrderTracking')) },
    { path: '/account', element: page(() => import('../pages/Account/Account')) },
    { path: '/reset', element: page(() => import('../pages/Account/Reset')) },
    { path: '*', element: <Empty title="Page not found"><Link to="/" className="btn">Home</Link></Empty> },
  ] },
]);
createRoot(document.getElementById('root')!).render(
  <StrictMode><MotionConfig reducedMotion="user"><RouterProvider router={router} /></MotionConfig></StrictMode>,
);
