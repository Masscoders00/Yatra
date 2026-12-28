/** Stand-in colours for a trip without a photo. */
const COVERS = ['from-gold-500 to-teal-900', 'from-teal-600 to-teal-900', 'from-lime-700 to-teal-900', 'from-orange-600 to-orange-900', 'from-slate-700 to-teal-900', 'from-teal-900 to-sky-900'];
export const cover = (id: string) => COVERS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COVERS.length];
