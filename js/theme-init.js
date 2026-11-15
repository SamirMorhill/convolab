/* Tema: se aplica antes de pintar para evitar el parpadeo */
(function(){var t=null;try{t=localStorage.getItem('convolab_theme')}catch(e){}
if(!t){t=(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}
document.documentElement.setAttribute('data-theme',t);document.documentElement.setAttribute('data-bs-theme',t);})();
