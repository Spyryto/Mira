const nodes=[...document.querySelectorAll('[data-journey-node]')];
document.querySelector('#journey-expand')?.addEventListener('click',()=>nodes.forEach(n=>n.open=true));
document.querySelector('#journey-collapse')?.addEventListener('click',()=>nodes.forEach(n=>n.open=false));
function reveal(){const el=document.getElementById(location.hash.slice(1));if(el?.matches('[data-journey-node]')){el.open=true;el.scrollIntoView()}}
window.addEventListener('hashchange',reveal);reveal();
