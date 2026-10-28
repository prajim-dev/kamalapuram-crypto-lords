// Stand-alone privacy page: the same text the game shows in its consent step.
import { privacyContent } from './legal/privacy';

document.getElementById('policy')!.append(privacyContent('h2'));
