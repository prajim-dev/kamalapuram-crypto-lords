import './style.css';
import { App } from './app';

const stage = document.getElementById('stage')!;
const app = new App(stage);
app.start();
// Lets layout tests jump straight to any screen in development builds only.
if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
