// Importe la fonction React 19 permettant de monter l'application dans le DOM
import {createRoot} from 'react-dom/client';
// Importe le composant racine de l'application
import App from './App.tsx';
// Importe la feuille de style globale (Tailwind CSS et animations)
import './index.css';

// Monte le composant App dans la balise #root de index.html
createRoot(document.getElementById('root')!).render(<App />);
