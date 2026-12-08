// Host task-owned hard admission, not Wasm engine fuel or preemption.
export const Admission=Object.freeze({Continue:0,Poll:1,DispatchFull:2});
export class GuestCooperationBudget {
  #remaining; #dispatch=0; #phase=0;
  constructor(fuel) {
    if(!Number.isSafeInteger(fuel)||fuel<1||fuel>100_000_000)
      throw new RangeError('invalid logical guest fuel');
    this.#remaining=fuel;
  }
  get remainingFuel(){return this.#remaining;}
  beginDispatch(){this.#dispatch=0;}
  admitOperation(weight) {
    if(!Number.isSafeInteger(weight)||weight<1||weight>128)
      throw new RangeError('invalid guest work weight');
    if(weight>this.#remaining)throw new Error('logical guest fuel exhausted');
    if(weight>512-this.#dispatch)return Admission.DispatchFull;
    this.#remaining-=weight;this.#dispatch+=weight;
    const total=this.#phase+weight;this.#phase=total&127;
    return total>=128?Admission.Poll:Admission.Continue;
  }
}
Object.freeze(GuestCooperationBudget.prototype);
Object.freeze(GuestCooperationBudget);
