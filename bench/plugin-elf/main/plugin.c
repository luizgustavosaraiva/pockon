// The bench plugin: hands the firmware the function that draws the frame, running from PSRAM.
#include "workload.h"

static void hang(void) {
  for (volatile uint32_t i = 0;; i++) {
  }
}

int main(int argc, char *argv[]) {
  if (argc < 1) return -1;
  bench_io_t *io = (bench_io_t *)argv[0];
  io->frame = bench_frame;
  io->compute = bench_compute;
  io->hang = hang;
  return 0;
}
