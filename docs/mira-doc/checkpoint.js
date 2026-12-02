// Native concept prototype; the production island will be compiled from Mira.
// n is fixed and every selectable checkpoint count divides n exactly.
const select=document.getElementById('checkpoint-count');
const result=document.getElementById('checkpoint-result');
const allowed=new Set([1,10,100,10000]);
const n=10000,format=new Intl.NumberFormat('it-IT');
function update(){
 const count=Number(select.value);
 if(!allowed.has(count))return;
 result.textContent=format.format(n*(count+1)/2);
}
if(select&&result){
 select.addEventListener('change',update);
 select.disabled=false;
 update();
}
