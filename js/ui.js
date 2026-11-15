/* ConvoLab · interruptor de modo claro/oscuro (solo interfaz) */
(function(){
  var root=document.documentElement,btn=document.getElementById('themeToggle'),lbl=document.getElementById('themeLbl');
  var meta=document.querySelector('meta[name="theme-color"]');
  function paint(t){
    root.setAttribute('data-theme',t);root.setAttribute('data-bs-theme',t);
    var dark=t==='dark';
    btn.setAttribute('aria-pressed',dark?'true':'false');
    btn.setAttribute('aria-label',dark?'Cambiar a modo claro':'Cambiar a modo oscuro');
    lbl.textContent=dark?'Claro':'Oscuro';
    if(meta)meta.setAttribute('content',dark?'#0b1622':'#0f2a43');
  }
  paint(root.getAttribute('data-theme')||'light');
  btn.addEventListener('click',function(){
    var t=root.getAttribute('data-theme')==='dark'?'light':'dark';
    paint(t);try{localStorage.setItem('convolab_theme',t)}catch(e){}
  });
})();

/* ConvoLab · UI móvil: barra inferior y desplazamiento horizontal (solo interfaz) */
(function(){
  var items=[].slice.call(document.querySelectorAll('#bottomNav .bn-item'));
  var tops={};[].forEach.call(document.querySelectorAll('#modeTabs [data-bs-target]'),function(b){tops[b.getAttribute('data-bs-target')]=b;});
  function sync(){items.forEach(function(it){var t=tops[it.getAttribute('data-bn')];var on=!!(t&&t.classList.contains('active'));
    it.classList.toggle('active',on);if(on)it.setAttribute('aria-current','page');else it.removeAttribute('aria-current');});}
  items.forEach(function(it){it.addEventListener('click',function(){var t=tops[it.getAttribute('data-bn')];if(t){t.click();window.scrollTo({top:0});}});});
  var mo=new MutationObserver(sync);Object.keys(tops).forEach(function(k){mo.observe(tops[k],{attributes:true,attributeFilter:['class']});});
  sync();
  /* centra el elemento activo dentro de una fila con scroll horizontal */
  function follow(rowId,sel){
    var row=document.getElementById(rowId);if(!row)return;
    function go(){var el=row.querySelector(sel);if(!el||row.scrollWidth<=row.clientWidth)return;
      var box=el.closest('#'+rowId+' > *')||el;
      row.scrollTo({left:box.offsetLeft-(row.clientWidth-box.offsetWidth)/2,behavior:'smooth'});}
    new MutationObserver(go).observe(row,{attributes:true,subtree:true,attributeFilter:['class']});
  }
  follow('pipeRow','.stage.active');
  follow('lsPills','.btn-primary');
})();
