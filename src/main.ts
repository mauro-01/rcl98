import './ui/style.css';
import { boot } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('RCL98: #app mount point is missing');
boot(root);
