# The plugin is not in the firmware: it lives in the "plugin" partition (partitions.csv), flashed separately with
# ../tools/pack.py and esptool (see ../README.md).
idf_component_register(SRCS "network.c"
                       INCLUDE_DIRS "." "../../common"
                       REQUIRES esp_timer esp_psram esp_wifi esp_netif esp_event nvs_flash esp_partition esp_rom)
# Build-time settings: idf.py -DSERVERS='"192.168.1.10"' build (required), and optionally -DPORT=8765 -DTALKS=30.
foreach(setting SERVERS PORT TALKS)
  if(DEFINED ${setting})
    target_compile_definitions(${COMPONENT_LIB} PRIVATE "${setting}=${${setting}}")
  endif()
endforeach()
