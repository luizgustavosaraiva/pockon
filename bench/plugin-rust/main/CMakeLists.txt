# No C code: the entry point (app_main) and the whole plugin come from the Rust library in ELF_LIBS.
idf_component_register(SRCS "empty.c")
