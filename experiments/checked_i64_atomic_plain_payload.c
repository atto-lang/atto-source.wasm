/* HOST_ONLY test payload, synchronized by the existing atomic kernel.
 * The producer writes only after acknowledgement; the consumer reads only
 * after publication. Ordinary Wasm memory operations, not atomic payloads. */
typedef unsigned long long U64;
static U64 words[2];
void plain_write(U64 value){words[0]=value;words[1]=~value;}
U64 plain_read(unsigned index){return index<2?words[index]:0;}
