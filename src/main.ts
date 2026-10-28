import './style.css';
import { App } from './app';

const stage = document.getElementById('stage')!;
const app = new App(stage);
app.start();
