# The embedded plugin: the C one by default, or another with -DPLUGIN_ELF=<path to the .app.elf> (the Rust one).
# Copied to build/plugin.app.elf, so the embedded symbol always has the same name.
if(NOT PLUGIN_ELF)
  set(PLUGIN_ELF ${CMAKE_CURRENT_LIST_DIR}/../../plugin-elf/build/plugin_bench.app.elf)
endif()
configure_file(${PLUGIN_ELF} ${CMAKE_BINARY_DIR}/plugin.app.elf COPYONLY)
idf_component_register(SRCS "bench.c" "../../common/workload.c"
                       INCLUDE_DIRS "." "../../common"
                       EMBED_FILES "${CMAKE_BINARY_DIR}/plugin.app.elf"
                       REQUIRES esp_timer esp_psram)
