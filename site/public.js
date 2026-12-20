document.querySelectorAll('.article pre').forEach(pre=>{
 const code=pre.querySelector('code');if(!code)return;
 const text=code.textContent;
 const button=document.createElement('button');button.className='copy no-print';button.type='button';button.textContent='Copy code';
 button.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(text);button.textContent='Copied';setTimeout(()=>button.textContent='Copy code',1400)}catch{button.textContent='Select code to copy'}});
 pre.prepend(button);
});
