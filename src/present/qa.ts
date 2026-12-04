/** Test hooks in production builds: open any page with ?qa (remembered for the tab, see main.tsx). */
export const QA = import.meta.env.DEV || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('pp-qa') === '1');
