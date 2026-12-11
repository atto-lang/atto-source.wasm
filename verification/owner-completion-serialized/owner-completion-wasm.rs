//! Serialized WebAssembly reference; raw exports are a trusted adapter ABI.
//! No guest authority, thread safety, wait primitive or production integration claim.
use std::cell::RefCell;
const END:u64=u64::MAX;
#[derive(Clone,Copy)]
struct Slot { phase:u8,g:u64,value:u64 }
struct Pump { slots:[Slot;64],free:[usize;64],ready:[usize;64],cap:usize,free_count:usize,head:usize,tail:usize,count:usize,live:usize,active:Option<usize>,sealed:bool }
impl Pump {
 fn new(cap:usize,seed:u64)->Self {
  let mut p=Self{slots:[Slot{phase:0,g:seed,value:0};64],free:[0;64],ready:[0;64],cap,free_count:0,head:0,tail:0,count:0,live:0,active:None,sealed:false};
  if seed!=END {for i in (0..cap).rev(){p.free[p.free_count]=i;p.free_count+=1;}}
  p
 }
 fn release(&mut self,i:usize){let x=&mut self.slots[i];x.phase=0;x.value=0;self.live-=1;if x.g!=END{self.free[self.free_count]=i;self.free_count+=1;}}
 fn valid(&self,i:usize,g:u64)->bool{i<self.cap&&self.slots[i].g==g&&self.slots[i].phase==1}
}
thread_local! { static P:RefCell<Option<Pump>>=const{RefCell::new(None)}; }
fn with<T>(f:impl FnOnce(&mut Pump)->T)->T{P.with(|p|f(p.borrow_mut().as_mut().expect("initialized")))}
#[no_mangle] pub extern "C" fn init(n:i32,seed:u64)->i32{P.with(|p|{let mut p=p.borrow_mut();if p.is_some()||!(1..=64).contains(&n){return 0}*p=Some(Pump::new(n as usize,seed));1})}
#[no_mangle] pub extern "C" fn reserve()->i32{with(|p|{if p.sealed||p.free_count==0{return -1}p.free_count-=1;let i=p.free[p.free_count];p.slots[i].g+=1;p.slots[i].phase=1;p.live+=1;i as i32})}
#[no_mangle] pub extern "C" fn generation(i:i32)->u64{with(|p|p.slots[i as usize].g)}
#[no_mangle] pub extern "C" fn complete(i:i32,g:u64,v:u64)->i32{with(|p|{let i=i as usize;if !p.valid(i,g){return 0}p.slots[i].value=v;p.slots[i].phase=2;p.ready[p.tail]=i;p.tail=(p.tail+1)%p.cap;p.count+=1;1})}
#[no_mangle] pub extern "C" fn cancel(i:i32,g:u64)->i32{with(|p|{let i=i as usize;if !p.valid(i,g){return 0}p.release(i);1})}
#[no_mangle] pub extern "C" fn seal(){with(|p|p.sealed=true)}
#[no_mangle] pub extern "C" fn take()->i32{with(|p|{if p.active.is_some(){return 3}if p.count==0{return if p.sealed&&p.live==0{2}else{0}}let i=p.ready[p.head];p.head=(p.head+1)%p.cap;p.count-=1;p.slots[i].phase=3;p.active=Some(i);1})}
#[no_mangle] pub extern "C" fn value()->u64{with(|p|p.slots[p.active.expect("active")].value)}
#[no_mangle] pub extern "C" fn finish()->i32{with(|p|{if let Some(i)=p.active.take(){p.release(i);1}else{0}})}
