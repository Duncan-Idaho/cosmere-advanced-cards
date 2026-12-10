import { MODULE_ID } from './constants';

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | init`);
});
