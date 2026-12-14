package com.northdevstudio.obdscout.scanner

import com.northdevstudio.obdscout.data.obd.Elm327Client
import com.northdevstudio.obdscout.data.transport.UsbCh340Transport
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EcuScoutLogicTest {

    @Test
    fun decodeMode01Bitmask_parsesSupportedPidsAndContinuationBit() {
        val payload = byteArrayOf(
            0x41, 0x00,
            0xBE.toByte(), 0x3E, 0xA8.toByte(), 0x13
        )
        val (pids, hasNext) = EcuScoutEngine.decodeMode01Bitmask(0x00, payload)

        assertTrue(hasNext)
        assertEquals(
            listOf(
                "0101", "0103", "0104", "0105", "0106", "0107",
                "010B", "010C", "010D", "010E", "010F",
                "0111", "0113", "0115",
                "011C", "011F", "0120"
            ),
            pids
        )
    }

    @Test
    fun decodeMode01Bitmask_stopsWhenBit31Clear() {
        val payload = byteArrayOf(
            0x41, 0x20,
            0x80.toByte(), 0x00, 0x00, 0x00
        )
        val (pids, hasNext) = EcuScoutEngine.decodeMode01Bitmask(0x20, payload)

        assertFalse(hasNext)
        assertEquals(listOf("0121"), pids)
    }

    @Test
    fun compareSnapshots_skipsHeaderBytesAndFormatsOffsetMinus40() {
        val snapP = DiffSnapshot(
            id = 1,
            label = "#1 P",
            timestamp = "12:00:00",
            coolantTempC = 32,
            frames = mapOf(
                "7E1:2102" to byteArrayOf(0x61, 0x02, 0x10, 0x20, 0x30, 0x40, 0x00, 0x46)
            )
        )
        val snapD = DiffSnapshot(
            id = 2,
            label = "#2 D",
            timestamp = "12:00:15",
            coolantTempC = 34,
            frames = mapOf(
                // Even if [00]/[01] differed, compareSnapshots must skip header bytes 0 and 1.
                "7E1:2102" to byteArrayOf(0x7F, 0x99.toByte(), 0x10, 0x20, 0x30, 0x40, 0x07, 0x48)
            )
        )

        val diff = EcuScoutEngine.compareSnapshots(snapP, snapD)
        assertEquals("#1 P", diff.fromLabel)
        assertEquals("#2 D", diff.toLabel)
        assertEquals(2, diff.changes.size)

        val gearByte = diff.changes[0]
        assertEquals("7E1:2102", gearByte.targetKey)
        assertEquals(6, gearByte.byteIndex)
        assertEquals(0x00, gearByte.oldVal)
        assertEquals(0x07, gearByte.newVal)
        assertEquals(
            "7E1:2102 [06]: 00 -> 07 (dec: 0 -> 7 | -40: -40 -> -33)",
            EcuScoutEngine.formatByteChange(gearByte)
        )

        val tempByte = diff.changes[1]
        assertEquals(7, tempByte.byteIndex)
        assertEquals(
            "7E1:2102 [07]: 46 -> 48 (dec: 70 -> 72 | -40: 30 -> 32)",
            EcuScoutEngine.formatByteChange(tempByte)
        )
    }

    @Test
    fun extendedPidsForHeader_coversTcuDataBlockOnTcmAndDataBlockOnEcm() {
        val tcu = EcuScoutEngine.extendedPidsForHeader("7E1")
        assertTrue(tcu.contains("21A1"))
        assertTrue(tcu.contains("21B0"))
        assertTrue(tcu.contains("21BF"))
        assertFalse(tcu.contains("21C0"))
        assertTrue(tcu.contains("2180"))

        val ecm = EcuScoutEngine.extendedPidsForHeader("7E0")
        assertTrue(ecm.contains("2181"))
        assertTrue(ecm.contains("2183"))
        assertFalse(ecm.contains("21A1"))
        assertTrue(ecm.contains("2130"))
    }

    @Test
    fun decodeMode01LiveAnchors_readRpmSpeedAndThrottle() {
        val rpmPayload = byteArrayOf(0x41, 0x0C, 0x1A, 0xF8.toByte())
        assertEquals(1726.0, EcuScoutEngine.decodeMode01Rpm(rpmPayload)!!, 0.001)
        assertEquals(null, EcuScoutEngine.decodeMode01Rpm(byteArrayOf(0x41, 0x0D, 0x00)))

        val speedPayload = byteArrayOf(0x41, 0x0D, 0x3C)
        assertEquals(60, EcuScoutEngine.decodeMode01Speed(speedPayload))
        assertEquals(null, EcuScoutEngine.decodeMode01Speed(byteArrayOf(0x41, 0x0C, 0x00)))

        val throttlePayload = byteArrayOf(0x41, 0x11, 0x80.toByte())
        assertEquals(50.2, EcuScoutEngine.decodeMode01Throttle(throttlePayload)!!, 0.05)
        assertEquals(null, EcuScoutEngine.decodeMode01Throttle(byteArrayOf(0x41, 0x0C, 0x00)))
    }

    @Test
    fun formatLiveAnchors_printsDashForMissingValues() {
        assertEquals(
            "RPM=812.5 | Speed=0 км/ч | Дроссель=12.9%",
            EcuScoutEngine.formatLiveAnchors(812.5, 0, 12.94)
        )
        assertEquals(
            "RPM=— | Speed=— км/ч | Дроссель=—",
            EcuScoutEngine.formatLiveAnchors(null, null, null)
        )
    }

    @Test
    fun findStateMarkers_keepsBytesStableWithinStateAndDifferentAcrossStates() {
        fun snap(id: Int, state: String, gearByte: Int, counter: Int) = DiffSnapshot(
            id = id,
            label = "#$id $state",
            timestamp = "12:00:0$id",
            coolantTempC = 60,
            frames = mapOf(
                "7E0:2102" to ByteArray(26).also {
                    it[0] = 0x61
                    it[1] = 0x02
                    it[24] = gearByte.toByte()
                    it[25] = counter.toByte()
                }
            ),
            stateLabel = state
        )

        val snapshots = listOf(
            snap(1, "P", 0x03, 0x0B),
            snap(2, "P", 0x03, 0x0A),
            snap(3, "R", 0x04, 0x0B),
            snap(4, "R", 0x04, 0x0A)
        )

        val markers = EcuScoutEngine.findStateMarkers(snapshots)
        assertEquals(1, markers.size)
        val marker = markers.single()
        assertEquals("7E0:2102", marker.targetKey)
        assertEquals(24, marker.byteIndex)
        assertEquals(mapOf("P" to 0x03, "R" to 0x04), marker.byState)
        assertEquals("7E0:2102 [24]: P=03 R=04", EcuScoutEngine.formatStateMarker(marker))
    }

    @Test
    fun findStateMarkers_requiresAtLeastTwoStatesAndTwoSamplesEach() {
        fun snap(id: Int, state: String, gearByte: Int) = DiffSnapshot(
            id = id,
            label = "#$id $state",
            timestamp = "12:00:0$id",
            coolantTempC = 60,
            frames = mapOf("7E0:2102" to byteArrayOf(0x61, 0x02, 0x00, 0x00, gearByte.toByte())),
            stateLabel = state
        )

        // Only one sample per state: single alternating samples must not be reported as markers.
        assertEquals(
            emptyList<StateByteMarker>(),
            EcuScoutEngine.findStateMarkers(listOf(snap(1, "P", 0x03), snap(2, "R", 0x04)))
        )
        // Same state twice: no cross-state evidence.
        assertEquals(
            emptyList<StateByteMarker>(),
            EcuScoutEngine.findStateMarkers(listOf(snap(1, "P", 0x03), snap(2, "P", 0x03)))
        )
    }

    @Test
    fun buildTripCsv_writesGearAndDashboardColumnsWithEmptyCellsForMissingValues() {
        val samples = listOf(
            TripSample(
                epochMs = 1_760_000_000_000,
                timeText = "12:00:01",
                rpm = 850.0,
                speedKph = 0,
                throttlePct = 0.0,
                coolantC = 62,
                gear = 3,
                gearHex = "610200",
                tcuHex = "61A0FF",
                loadPct = 25.5,
                mafGps = 3.21,
                mapKpa = 101,
                iatC = 25,
                fuelLevelPct = 50.0,
                shortTrimPct = -1.5,
                longTrimPct = 2.3,
                timingAdvanceDeg = 10.0,
                lambda = 1.0,
                engineRunSec = 1234,
                moduleVoltage = 12.34,
                adapterVoltage = 14.42,
                cvvtOilC = 132.0,
                wot = true,
                fuelCut = false,
                knock = false,
                knockRetardDeg = listOf(0.0, -48.0, 0.0, -48.0),
                outputRpm = 400.0,
                slipRpm = 16.0,
                tccLock = true,
                turbineRpm = 500.0,
                dt1 = 5,
                ipwMs = 61.5,
                catTempC = 612.3,
                pedalDPct = 27.5,
                fuelSysStatus = 2,
                o2B1S1V = 0.725,
                cmdLambda = 0.996
            ),
            TripSample(
                epochMs = 1_760_000_001_000,
                timeText = "12:00:02",
                rpm = null,
                speedKph = null,
                throttlePct = null,
                coolantC = null,
                gear = null,
                gearHex = null,
                tcuHex = null
            )
        )

        val csv = EcuScoutEngine.buildTripCsv(samples)
        fun row(vararg cells: String) = cells.joinToString(";")
        assertEquals(
            listOf(
                "epoch_ms;time;rpm;speed_kmh;throttle_pct;coolant_c;gear;load_pct;maf_gs;map_kpa;" +
                    "iat_c;fuel_pct;stft_pct;ltft_pct;timing_deg;lambda;run_s;vbat;atrv_v;" +
                    "frame_7E0_2102;frame_7E1_21A0;" +
                    "cvvt_c;wot;fuel_cut;knock;kr1_deg;kr2_deg;kr3_deg;kr4_deg;output_rpm;slip_rpm;tcc_lock;turbine_rpm;dt1;ipw_ms;" +
                    "cat_temp_c;pedal_d_pct;fuel_sys;o2_b1s1_v;cmd_lambda",
                row(
                    "1760000000000", "12:00:01", "850.0", "0", "0.0", "62", "3",
                    "25.5", "3.21", "101", "25", "50.0", "-1.5", "2.3", "10.0", "1.0",
                    "1234", "12.340", "14.420", "610200", "61A0FF",
                    "132.0", "1", "0", "0", "0.0", "-48.0", "0.0", "-48.0", "400.0", "16.0", "1",
                    "500.0", "5", "61.5", "612.3", "27.5", "2", "0.725", "0.996"
                ),
                row(
                    "1760000001000", "12:00:02", "", "", "", "", "", "", "", "",
                    "", "", "", "", "", "", "", "", "", "", "",
                    "", "", "", "", "", "", "", "", "", "", "", "", "", "",
                    "", "", "", "", ""
                )
            ),
            csv.trim().lines()
        )
    }

    @Test
    fun buildTripCsv_writesGearAsPnDigitsAndReverse() {
        fun sample(gear: Int?) = TripSample(1_000, "12:00:00", 700.0, 0, 0.0, 60, gear, null, null)
        val csv = EcuScoutEngine.buildTripCsv(
            listOf(sample(0), sample(1), sample(0x0E), sample(null))
        )
        val gearCells = csv.trim().lines().drop(1).map { it.split(";")[6] }
        assertEquals(listOf("P/N", "1", "R", ""), gearCells)
    }

    @Test
    fun decodeDashboardPids_applyStandardSaeFormulas() {
        // 0104 load and 012F fuel level: A*100/255
        assertEquals(
            50.2,
            EcuScoutEngine.decodeMode01PercentByte(byteArrayOf(0x41, 0x04, 0x80.toByte()), 0x04)!!,
            0.05
        )
        assertEquals(
            100.0,
            EcuScoutEngine.decodeMode01PercentByte(byteArrayOf(0x41, 0x2F, 0xFF.toByte()), 0x2F)!!,
            0.05
        )
        // 0110 MAF: (256A+B)/100 g/s
        assertEquals(
            13.37,
            EcuScoutEngine.decodeMode01Maf(byteArrayOf(0x41, 0x10, 0x05, 0x39))!!,
            0.001
        )
        // 010B MAP: A kPa; 010F IAT: A-40
        assertEquals(101, EcuScoutEngine.decodeMode01Map(byteArrayOf(0x41, 0x0B, 0x65)))
        assertEquals(25, EcuScoutEngine.decodeMode01Iat(byteArrayOf(0x41, 0x0F, 0x41)))
        // 0106/0107 trims: (A-128)*100/128
        assertEquals(
            -3.125,
            EcuScoutEngine.decodeMode01Trim(byteArrayOf(0x41, 0x06, 0x7C), 0x06)!!,
            0.001
        )
        assertEquals(
            25.0,
            EcuScoutEngine.decodeMode01Trim(byteArrayOf(0x41, 0x07, 0xA0.toByte()), 0x07)!!,
            0.001
        )
        // 010E timing: A/2-64
        assertEquals(
            10.0,
            EcuScoutEngine.decodeMode01Timing(byteArrayOf(0x41, 0x0E, 0x94.toByte()))!!,
            0.001
        )
        // 0124 lambda: (256A+B)/32768
        assertEquals(
            1.0,
            EcuScoutEngine.decodeMode01Lambda(byteArrayOf(0x41, 0x24, 0x80.toByte(), 0x00))!!,
            0.001
        )
        // wrong PID or short payload -> null
        assertEquals(null, EcuScoutEngine.decodeMode01Map(byteArrayOf(0x41, 0x0F, 0x41)))
        assertEquals(null, EcuScoutEngine.decodeMode01Maf(byteArrayOf(0x41, 0x10, 0x05)))
        assertEquals(null, EcuScoutEngine.decodeMode01Timing(null))
    }

    @Test
    fun findSampleGaps_marksIntervalsAboveTolerance() {
        fun sample(epochMs: Long) = TripSample(epochMs, "t", null, null, null, null, null, null, null)
        val samples = listOf(
            sample(10_000),
            sample(11_000),
            sample(14_000),
            sample(15_000),
            sample(20_500)
        )

        val gaps = EcuScoutEngine.findSampleGaps(samples, expectedIntervalMs = 1_000, toleranceFactor = 2.0)
        assertEquals(2, gaps.size)
        assertEquals(14_000L, gaps[0].atMs)
        assertEquals(3_000L, gaps[0].intervalMs)
        assertEquals(20_500L, gaps[1].atMs)
        assertEquals(5_500L, gaps[1].intervalMs)
        assertEquals(emptyList<SampleGap>(), EcuScoutEngine.findSampleGaps(emptyList(), 1_000))
    }

    @Test
    fun signalCatalog_usesUniqueKeysAndDocumentsTccLockup() {
        val catalog = EcuScoutEngine.SIGNAL_CATALOG
        assertEquals(catalog.size, catalog.map { it.key }.distinct().size)

        val gear = catalog.single { it.key == "7E1:21A0[23]" }
        assertEquals(23, gear.byteIndex)
        assertEquals("confirmed", gear.status)
        assertTrue(gear.name.contains("gear", ignoreCase = true))
        assertTrue(gear.formula.contains("0x0E = R"))
        assertFalse(gear.formula.contains("гипотез"))

        val selector = catalog.single { it.key == "7E1:21A0[22]" }
        assertEquals(22, selector.byteIndex)
        assertEquals("confirmed", selector.status)
        assertTrue(selector.formula.contains("0x0B = P"))
        assertTrue(selector.formula.contains("0x08 = D"))

        val tcc = catalog.single { it.key == "7E1:21A0[24]" }
        assertEquals(24, tcc.byteIndex)
        assertEquals("confirmed", tcc.status)
        assertTrue(tcc.formula.contains("0x10"))
        assertTrue(tcc.note.contains("190.2"))
        assertTrue(tcc.note.contains("36.5"))
        assertTrue(tcc.note.contains("0x00"))

        val atf = catalog.single { it.key == "7E1:21A0[15]" }
        assertEquals("confirmed", atf.status)
        assertEquals("°C", atf.units)
        assertTrue(atf.formula.contains("-40"))

        val cvvt = catalog.single { it.key == "7E0:2101[36]" }
        assertEquals(36, cvvt.byteIndex)
        assertEquals("confirmed", cvvt.status)
        assertEquals("°C", cvvt.units)
        assertTrue(cvvt.formula.contains("0.75"))

        val wot = catalog.single { it.key == "7E0:2104[11]" }
        assertEquals("plugin", wot.status)
        assertTrue(wot.formula.contains("& 1"))

        val fuelCut = catalog.single { it.key == "7E0:2104[10]" }
        assertEquals("confirmed", fuelCut.status)
        assertTrue(fuelCut.formula.contains("& 8"))

        val knockDet = catalog.single { it.key == "7E0:2104[23]" }
        assertEquals("plugin", knockDet.status)
        assertTrue(knockDet.formula.contains("& 1"))

        val knockRet = catalog.single { it.key == "7E0:2119[23-26]" }
        assertEquals("confirmed", knockRet.status)
        assertEquals("°", knockRet.units)
        assertTrue(knockRet.formula.contains("191.25"))

        val output = catalog.single { it.key == "7E1:21A0[13:14]" }
        assertEquals("rpm", output.units)
        assertTrue(output.formula.contains("0.25"))

        val slip = catalog.single { it.key == "7E1:21A0[18:19]" }
        assertEquals("rpm", slip.units)
        assertTrue(slip.formula.contains("512"))

        val turbine = catalog.single { it.key == "7E1:21A0[11:12]" }
        assertEquals("rpm", turbine.units)
        assertTrue(turbine.formula.contains("0.25"))

        val dt1 = catalog.single { it.key == "7E1:21A1[6]" }
        assertEquals(6, dt1.byteIndex)
        assertEquals("plugin", dt1.status)
        assertTrue(dt1.formula.contains("& 7"))

        val ipw = catalog.single { it.key == "7E0:2102[24]" }
        assertEquals(24, ipw.byteIndex)
        assertEquals("confirmed", ipw.status)
        assertEquals("ms", ipw.units)
        assertTrue(ipw.formula.contains("0.8192"))

        // Шкалы приборки из таблицы EX-плагина (min/max) + шкала тахометра Monitor
        val rpmDef = catalog.single { it.key == "7E0:010C" }
        assertEquals(0.0, rpmDef.min!!, 0.0)
        assertEquals(7000.0, rpmDef.max!!, 0.0)
        assertEquals(-512.0, slip.min!!, 0.0)
        assertEquals(4000.0, slip.max!!, 0.0)
        assertEquals(0.0, turbine.min!!, 0.0)
        assertEquals(7000.0, turbine.max!!, 0.0)
        assertEquals(0.0, output.min!!, 0.0)
        assertEquals(7000.0, output.max!!, 0.0)
        assertEquals(-40.0, atf.min!!, 0.0)
        assertEquals(145.0, atf.max!!, 0.0)
        assertEquals(-40.0, cvvt.min!!, 0.0)
        assertEquals(145.0, cvvt.max!!, 0.0)
        assertEquals(-48.0, knockRet.min!!, 0.0)
        assertEquals(0.0, knockRet.max!!, 0.0)
        assertEquals(0.0, wot.min!!, 0.0)
        assertEquals(1.0, wot.max!!, 0.0)
        assertEquals(0.0, fuelCut.min!!, 0.0)
        assertEquals(1.0, fuelCut.max!!, 0.0)
        assertEquals(0.0, knockDet.min!!, 0.0)
        assertEquals(1.0, knockDet.max!!, 0.0)
        assertEquals(0.0, dt1.min!!, 0.0)
        assertEquals(7.0, dt1.max!!, 0.0)

        assertTrue(
            catalog.any {
                it.key == "7E0:010C" && it.status == "confirmed" && it.units == "rpm"
            }
        )
        assertTrue(catalog.any { it.key == "7E0:011F" && it.status == "confirmed" })
        assertTrue(catalog.any { it.key == "7E0:0142" && it.status == "confirmed" })
        assertTrue(catalog.any { it.key == "7E0:0110" && it.status == "unsupported" })
        assertTrue(catalog.all { it.formula.isNotBlank() && it.units.isNotBlank() })
    }

    @Test
    fun buildSessionJson_emitsMetadataQualityCatalogAndSamples() {
        val samples = listOf(
            TripSample(
                1_000, "12:00:00", 800.0, 0, 0.0, 60, 0, null, null, null,
                cvvtOilC = 132.0,
                wot = true,
                fuelCut = false,
                knock = false,
                knockRetardDeg = listOf(0.0, -48.0, 0.0, -48.0),
                outputRpm = 400.0,
                slipRpm = 16.0,
                tccLock = true,
                turbineRpm = 500.0,
                dt1 = 5,
                ipwMs = 61.5,
                catTempC = 540.5,
                pedalDPct = 22.0,
                fuelSysStatus = 2,
                o2B1S1V = 0.450,
                cmdLambda = 1.000
            )
        )
        val json = EcuScoutEngine.buildSessionJson(
            SessionExport(
                createdAt = "2026-12-07T21:00:00",
                adapterBanner = "ELM327 v1.5",
                baudRate = 38400,
                vin = "KNM\"AW",
                cvn = "1234ABCD",
                ecuName = "ECM-G4KE",
                activeHeaders = listOf("7E0", "7E1"),
                supportedMode01 = listOf("010C", "010D"),
                dtcLines = listOf("DTC 7E0 Mode 03 (сохранённые): нет кодов"),
                mode06 = listOf(Mode06Record(0x0B, 0x21, 0x09, 18, 0, 256)),
                usbDropouts = 1,
                samples = samples,
                mode01ExtraSnapshot = listOf(
                    Mode01SnapshotEntry("0146", "0146_raw_temp", "41463E", "сырое 22 °C (не ambient)")
                )
            )
        )

        assertTrue(json.contains("\"schema\": \"obdscout.session.v1\""))
        assertTrue(json.contains("\"vin\": \"KNM\\\"AW\""))
        assertTrue(json.contains("\"cvn\": \"1234ABCD\""))
        assertTrue(json.contains("\"usbDropouts\": 1"))
        assertTrue(json.contains("\"samples\": 1"))
        assertTrue(json.contains("\"mid\": \"0B\""))
        assertTrue(json.contains("\"status\": \"confirmed\""))
        assertTrue(json.contains("\"status\": \"plugin\""))
        assertTrue(json.contains("\"key\": \"7E1:21A0[23]\""))
        assertTrue(json.contains("\"gear\": 0"))
        assertTrue(json.contains("\"gearLabel\": \"P/N\""))
        assertTrue(json.contains("\"runTimeS\""))
        assertTrue(json.contains("\"adapterVoltage\""))
        assertTrue(json.contains("\"cvvtOilC\": 132.0"))
        assertTrue(json.contains("\"wot\": true"))
        assertTrue(json.contains("\"fuelCut\": false"))
        assertTrue(json.contains("\"knock\": false"))
        assertTrue(json.contains("\"knockRetard\": [0.0, -48.0, 0.0, -48.0]"))
        assertTrue(json.contains("\"outputRpm\": 400.0"))
        assertTrue(json.contains("\"slipRpm\": 16.0"))
        assertTrue(json.contains("\"turbineRpm\": 500.0"))
        assertTrue(json.contains("\"tccLock\": true"))
        assertTrue(json.contains("\"dt1\": 5"))
        assertTrue(json.contains("\"ipwMs\": 61.5"))
        assertTrue(json.contains("\"catTempC\": 540.5"))
        assertTrue(json.contains("\"pedalDPct\": 22.0"))
        assertTrue(json.contains("\"fuelSysStatus\": 2"))
        assertTrue(json.contains("\"o2B1S1V\": 0.450"))
        assertTrue(json.contains("\"cmdLambda\": 1.000"))
        assertTrue(json.contains("\"mode01ExtraSnapshot\""))
        assertTrue(json.contains("\"pid\": \"0146\""))
        assertTrue(json.contains("\"min\": -512"))
        assertTrue(json.contains("\"max\": 4000"))
        assertTrue(json.contains("\"key\": \"7E1:21A1[6]\""))
        assertTrue(json.contains("\"rpm\": 800.0"))
        assertTrue(json.endsWith("}\n"))
    }

    @Test
    fun buildSessionJson_serializesNonFiniteNumbersAsNull() {
        val samples = listOf(
            TripSample(1_000, "12:00:00", Double.NaN, 0, Double.POSITIVE_INFINITY, 60, 0, null, null, null)
        )
        val json = EcuScoutEngine.buildSessionJson(
            SessionExport(
                createdAt = "2026-12-07T21:00:00",
                adapterBanner = null,
                baudRate = null,
                vin = null,
                cvn = null,
                ecuName = null,
                activeHeaders = emptyList(),
                supportedMode01 = emptyList(),
                dtcLines = emptyList(),
                mode06 = emptyList(),
                usbDropouts = 0,
                samples = samples
            )
        )
        assertTrue(json.contains("\"rpm\": null"))
        assertTrue(json.contains("\"throttle\": null"))
        assertFalse(json.contains("NaN"))
        assertFalse(json.contains("Infinity"))
    }

    @Test
    fun formatTripSummary_reportsDurationRangesAndGearHistogram() {
        val samples = listOf(
            TripSample(1_000, "12:00:00", 800.0, 0, 0.0, 60, null, null, null),
            TripSample(61_000, "12:01:00", 2400.0, 98, 40.5, 90, null, null, null)
        )

        assertEquals(
            "Start 12:00:00 -> Stop 12:01:00, 2 сэмплов, 1 мин 0 с | RPM 800–2400 | Speed 0–98 км/ч | ОЖ 60–90 °C",
            EcuScoutEngine.formatTripSummary(samples)
        )

        val withGear = listOf(
            TripSample(1_000, "12:00:00", 800.0, 0, 0.0, 60, 0, null, null),
            TripSample(2_000, "12:00:01", 900.0, 10, 10.0, 60, 1, null, null),
            TripSample(3_000, "12:00:02", 1200.0, 20, 10.0, 60, 1, null, null),
            TripSample(4_000, "12:00:03", 750.0, 2, 0.0, 60, 0x0E, null, null)
        )
        assertTrue(
            EcuScoutEngine.formatTripSummary(withGear)
                .endsWith("| Передачи: P/N×1 R×1 1×2")
        )
        assertEquals(
            "(нет данных лога поездки)",
            EcuScoutEngine.formatTripSummary(emptyList())
        )
    }

    @Test
    fun decodeTcuGear_readsEngagedGearFrom21A0Byte23() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        frame[23] = 0x03

        assertEquals(3, EcuScoutEngine.decodeTcuGear(frame))
        frame[23] = 0x00
        assertEquals(0, EcuScoutEngine.decodeTcuGear(frame))
        frame[23] = 0x0E
        assertEquals(0x0E, EcuScoutEngine.decodeTcuGear(frame))

        assertEquals(null, EcuScoutEngine.decodeTcuGear(frame.copyOf(23)))
        val wrongPid = frame.copyOf().also { it[1] = 0xA1.toByte() }
        assertEquals(null, EcuScoutEngine.decodeTcuGear(wrongPid))
        assertEquals(null, EcuScoutEngine.decodeTcuGear(null))
    }

    @Test
    fun gearLabel_mapsPnGearsAndReverse() {
        assertEquals("P/N", EcuScoutEngine.gearLabel(0))
        assertEquals("3", EcuScoutEngine.gearLabel(3))
        assertEquals("6", EcuScoutEngine.gearLabel(6))
        assertEquals("R", EcuScoutEngine.gearLabel(0x0E))
        assertEquals("—", EcuScoutEngine.gearLabel(null))
        assertEquals("—", EcuScoutEngine.gearLabel(0x0F))
    }

    @Test
    fun knownGearState_acceptsPnGearsAndReverse() {
        assertTrue(EcuScoutEngine.isKnownGear(0))
        assertTrue(EcuScoutEngine.isKnownGear(1))
        assertTrue(EcuScoutEngine.isKnownGear(6))
        assertTrue(EcuScoutEngine.isKnownGear(0x0E))
        assertFalse(EcuScoutEngine.isKnownGear(7))
        assertFalse(EcuScoutEngine.isKnownGear(0x0F))
    }

    @Test
    fun tripMode01Pids_pollsOnlySupportedPidsAndAddsRunTimeAndVoltage() {        val live = listOf(
            "0104", "0105", "0106", "0107", "010B", "010C", "010D", "010E",
            "010F", "0111", "011F", "0142"
        )
        val plan = EcuScoutEngine.tripMode01Pids(live)
        assertFalse(plan.contains("0110"))
        assertFalse(plan.contains("012F"))
        assertFalse(plan.contains("0124"))
        assertTrue(plan.contains("011F"))
        assertTrue(plan.contains("0142"))
        assertTrue(plan.contains("010C"))
        assertEquals(plan.distinct(), plan)
        assertEquals(emptyList<String>(), EcuScoutEngine.tripMode01Pids(emptyList()))
    }

    @Test
    fun decodeRunTimeAndModuleVoltage_applySaeFormulas() {
        assertEquals(0x1234, EcuScoutEngine.decodeMode01RunTime(byteArrayOf(0x41, 0x1F, 0x12, 0x34)))
        assertEquals(
            12.345,
            EcuScoutEngine.decodeMode01ModuleVoltage(byteArrayOf(0x41, 0x42, 0x30, 0x39))!!,
            0.0005
        )
        assertEquals(null, EcuScoutEngine.decodeMode01RunTime(byteArrayOf(0x41, 0x1F, 0x12)))
        assertEquals(null, EcuScoutEngine.decodeMode01ModuleVoltage(null))
    }

    @Test
    fun decodeAdapterVoltage_parsesAtRvResponseAndRejectsGarbage() {
        assertEquals(14.4, EcuScoutEngine.decodeAdapterVoltage("14.4V")!!, 0.001)
        assertEquals(12.6, EcuScoutEngine.decodeAdapterVoltage("12.6")!!, 0.001)
        assertEquals(12.6, EcuScoutEngine.decodeAdapterVoltage(" 12.6v ")!!, 0.001)
        assertEquals(null, EcuScoutEngine.decodeAdapterVoltage("NO DATA"))
        assertEquals(null, EcuScoutEngine.decodeAdapterVoltage("?"))
        assertEquals(null, EcuScoutEngine.decodeAdapterVoltage(""))
        assertEquals(null, EcuScoutEngine.decodeAdapterVoltage(null))
        assertEquals(null, EcuScoutEngine.decodeAdapterVoltage("99V"))
    }

    @Test
    fun probeDidsForHeader_prioritizesVinDidOnBcm7C6AndCoversNewCandidates() {
        val dids = EcuScoutEngine.probeDidsForHeader("7C6")
        assertEquals("22F190", dids.first())
        assertTrue(dids.containsAll(listOf("22F187", "22F189", "22F18C")))

        assertEquals(listOf("22F187", "22F190"), EcuScoutEngine.probeDidsForHeader("7E5"))
        assertTrue(
            EcuScoutEngine.BODY_MODULE_CANDIDATES.containsAll(listOf("7A0", "7D0", "7D8"))
        )
    }

    @Test
    fun decodeUdsVin_extractsSeventeenCharsFromF190() {
        val vin = "KNMAW81DME0123456"
        val payload = byteArrayOf(0x62, 0xF1.toByte(), 0x90.toByte()) + vin.toByteArray()
        assertEquals(vin, EcuScoutEngine.decodeUdsVin(payload))

        assertEquals(null, EcuScoutEngine.decodeUdsVin(byteArrayOf(0x7F, 0x22, 0x31)))
        assertEquals(
            null,
            EcuScoutEngine.decodeUdsVin(byteArrayOf(0x62, 0xF1.toByte(), 0x90.toByte(), 0x41))
        )
        assertEquals(null, EcuScoutEngine.decodeUdsVin(null))
    }

    @Test
    fun decodeDtcResponse_parsesStoredAndPendingCodesAndSkipsEmptySlots() {
        assertEquals(
            listOf("P0133", "P0300"),
            EcuScoutEngine.decodeDtcResponse(byteArrayOf(0x43, 0x02, 0x01, 0x33, 0x03, 0x00))
        )
        assertEquals(
            listOf("P0133"),
            EcuScoutEngine.decodeDtcResponse(
                byteArrayOf(0x43, 0x03, 0x01, 0x33, 0x00, 0x00, 0xFF.toByte(), 0xFF.toByte())
            )
        )
        assertEquals(
            listOf("U0123", "C0100"),
            EcuScoutEngine.decodeDtcResponse(
                byteArrayOf(0x47, 0x02, 0xC1.toByte(), 0x23, 0x41, 0x00)
            )
        )
        assertEquals(emptyList<String>(), EcuScoutEngine.decodeDtcResponse(byteArrayOf(0x41, 0x00)))
        assertEquals(emptyList<String>(), EcuScoutEngine.decodeDtcResponse(null))
    }

    @Test
    fun decodeMode06Record_parsesMidTidUasAndLimits() {
        val payload = byteArrayOf(
            0x46, 0x0B, 0x21, 0x09, 0x00, 0x12, 0x00, 0x00, 0x01, 0x00
        )
        val rec = EcuScoutEngine.decodeMode06Record(payload)!!
        assertEquals(0x0B, rec.mid)
        assertEquals(0x21, rec.tid)
        assertEquals(0x09, rec.uas)
        assertEquals(18, rec.value)
        assertEquals(0, rec.min)
        assertEquals(256, rec.max)
        assertEquals(
            "MID 0B TID 21 UAS=09: 18 (0x0012, min 0, max 256)",
            EcuScoutEngine.formatMode06Record(rec)
        )

        assertEquals(null, EcuScoutEngine.decodeMode06Record(byteArrayOf(0x46, 0x0B)))
        assertEquals(
            null,
            EcuScoutEngine.decodeMode06Record(
                byteArrayOf(0x41, 0x0B, 0x21, 0x09, 0, 0, 0, 0, 0, 0)
            )
        )
        assertEquals(null, EcuScoutEngine.decodeMode06Record(null))
    }

    @Test
    fun decodeMode06Records_parsesEveryNineByteGroupAfterEchoedMid() {
        // J1979 layout: 46 (MID TID UAS V2 MIN2 MAX2)×2, MID 0x0B repeated per group.
        val nineByte = byteArrayOf(
            0x46,
            0x0B, 0x01, 0x09, 0x00, 0x12, 0x00, 0x00, 0x01, 0x00,
            0x0B, 0x02, 0x09, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
        )
        val records = EcuScoutEngine.decodeMode06Records(nineByte)
        assertEquals(2, records.size)
        assertEquals(0x0B, records[0].mid)
        assertEquals(0x01, records[0].tid)
        assertEquals(0x0012, records[0].value)
        assertEquals(0x0100, records[0].max)
        assertEquals(0x02, records[1].tid)

        // Alternative layout: MID once, 8-byte groups (TID UAS V2 MIN2 MAX2).
        val midOnce = byteArrayOf(
            0x46, 0x0B,
            0x01, 0x09, 0x00, 0x12, 0x00, 0x00, 0x01, 0x00,
            0x02, 0x09, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
        )
        assertEquals(2, EcuScoutEngine.decodeMode06Records(midOnce).size)

        assertEquals(emptyList<Mode06Record>(), EcuScoutEngine.decodeMode06Records(null))
        assertEquals(emptyList<Mode06Record>(), EcuScoutEngine.decodeMode06Records(byteArrayOf(0x46, 0x0B)))
    }

    @Test
    fun parseMode06Bitmap_tidPageKeepsEchoedBaseAndTreatsBit31AsContinuation() {
        // TID page 0 echo: 46 0B 00 + bitmap with TID 0x01 (bit0) and bit31 (last LSB) continuation.
        val tidPayload = byteArrayOf(0x46, 0x0B, 0x00, 0x80.toByte(), 0x00, 0x00, 0x01)
        val (tids, hasNextTid) = EcuScoutEngine.parseMode06Bitmap(tidPayload, expectedMid = 0x0B)!!
        assertEquals(listOf(0x01), tids)
        assertTrue(hasNextTid)

        // Next TID page 0x20 echo must shift values by 0x20, not by the MID.
        val page2 = byteArrayOf(0x46, 0x0B, 0x20, 0x80.toByte(), 0x00, 0x00, 0x00)
        val (tids2, hasNext2) = EcuScoutEngine.parseMode06Bitmap(page2, expectedMid = 0x0B)!!
        assertEquals(listOf(0x21), tids2)
        assertFalse(hasNext2)
    }

    @Test
    fun parseMode06Bitmap_readsMidAndTidBitmapsWithContinuationBit() {
        val midPayload = byteArrayOf(0x46, 0x00, 0x00, 0x00, 0x10, 0x00)
        val (mids, hasNextMid) = EcuScoutEngine.parseMode06Bitmap(midPayload, expectedMid = 0)!!
        assertEquals(listOf(0x14), mids)
        assertFalse(hasNextMid)

        val tidPayload = byteArrayOf(0x46, 0x0B, 0x00, 0x00, 0x00, 0x00, 0x01)
        val (tids, hasNextTid) = EcuScoutEngine.parseMode06Bitmap(tidPayload, expectedMid = 0x0B)!!
        assertEquals(emptyList<Int>(), tids)
        assertTrue(hasNextTid)

        // Next MID page: continuation bit alone must not be reported as MID 0x20.
        val nextMidPage = byteArrayOf(0x46, 0x20, 0x80.toByte(), 0x00, 0x00, 0x01)
        val (nextMids, nextHasNext) = EcuScoutEngine.parseMode06Bitmap(nextMidPage, expectedMid = 0x20)!!
        assertEquals(listOf(0x21), nextMids)
        assertTrue(nextHasNext)

        assertEquals(null, EcuScoutEngine.parseMode06Bitmap(midPayload, expectedMid = 0x0B))
        assertEquals(null, EcuScoutEngine.parseMode06Bitmap(null))
    }

    @Test
    fun diffMode06Values_reportsGrowthDropAndNewTids() {
        val before = mapOf("0B21" to 10, "0B22" to 5, "0C01" to 5)
        val after = mapOf("0B21" to 14, "0B22" to 2, "0C01" to 5, "0C02" to 1)

        assertEquals(
            listOf(
                "MID 0B TID 21: +4 (10 -> 14)",
                "MID 0B TID 22: -3 (5 -> 2)",
                "MID 0C TID 02: новый TID, значение 1"
            ),
            EcuScoutEngine.diffMode06Values(before, after)
        )
        assertEquals(
            emptyList<String>(),
            EcuScoutEngine.diffMode06Values(before, before)
        )
    }

    @Test
    fun decodeCvn_readsFourHexBytesFromMode09Payload() {
        assertEquals(
            "1234ABCD",
            EcuScoutEngine.decodeCvn(
                byteArrayOf(0x49, 0x06, 0x12, 0x34, 0xAB.toByte(), 0xCD.toByte())
            )
        )
        assertEquals(
            null,
            EcuScoutEngine.decodeCvn(byteArrayOf(0x49, 0x0A, 0x00, 0x00, 0x00, 0x00))
        )
        assertEquals(null, EcuScoutEngine.decodeCvn(null))
    }

    @Test
    fun decodeCvn_skipsNumberOfCvnByteWhenPresent() {
        assertEquals(
            "1FD9B900",
            EcuScoutEngine.decodeCvn(
                byteArrayOf(0x49, 0x06, 0x01, 0x1F, 0xD9.toByte(), 0xB9.toByte(), 0x00)
            )
        )
    }

    @Test
    fun decodeEcuNameStripsMode09Header() {
        val payload = byteArrayOf(0x49, 0x0A) + "ECM-G4KE".toByteArray()
        assertEquals("ECM-G4KE", EcuScoutEngine.decodeEcuName(payload))
        assertEquals(null, EcuScoutEngine.decodeEcuName(byteArrayOf(0x49, 0x0A, 0x41)))
        assertEquals(null, EcuScoutEngine.decodeEcuName(null))
    }

    @Test
    fun describeUdsProbe_formatsNoAnswerNrcAndPositiveResponse() {
        assertEquals(
            "Модуль 7D1: нет ответа (22F187/22F190)",
            EcuScoutEngine.describeUdsProbe("7D1", "", null)
        )
        assertEquals(
            "Модуль 7D1: NRC 0x31 на 22F190 (присутствует, DID закрыт)",
            EcuScoutEngine.describeUdsProbe("7D1", "22F190", byteArrayOf(0x7F, 0x22, 0x31))
        )
        val positive = byteArrayOf(0x62, 0xF1.toByte(), 0x87.toByte()) + "58910".toByteArray()
        assertEquals(
            "Модуль 7D1: ответ 22F187 (8B): 62 F1 87 35 38 39 31 30 | ASCII: 58910",
            EcuScoutEngine.describeUdsProbe("7D1", "22F187", positive)
        )
    }

    @Test
    fun describeUdsProbe_marksResponseFromNonStandardCanId() {
        val positive = byteArrayOf(0x62, 0xF1.toByte(), 0x90.toByte())
        assertEquals(
            "Модуль 7E2: ответ 22F190 (3B): 62 F1 90",
            EcuScoutEngine.describeUdsProbe("7E2", "22F190", positive, "7EA")
        )
        assertEquals(
            "Модуль 7E2: ответ с 7D9 22F190 (3B): 62 F1 90",
            EcuScoutEngine.describeUdsProbe("7E2", "22F190", positive, "7D9")
        )
    }

    @Test
    fun describeUdsProbe_negativeResponseAlsoNamesResponder() {
        assertEquals(
            "Модуль 7E2: NRC 0x11 (сервис не поддерживается) с 7D9 на 22F190 (присутствует, DID закрыт)",
            EcuScoutEngine.describeUdsProbe(
                "7E2", "22F190", byteArrayOf(0x7F, 0x22, 0x11), "7D9"
            )
        )
        assertEquals(
            "Модуль 7E2: NRC 0x11 (сервис не поддерживается) на 22F190 (присутствует, DID закрыт)",
            EcuScoutEngine.describeUdsProbe(
                "7E2", "22F190", byteArrayOf(0x7F, 0x22, 0x11), "7EA"
            )
        )
        assertEquals(
            "Модуль 7D1: NRC 0x31 на 22F190 (присутствует, DID закрыт)",
            EcuScoutEngine.describeUdsProbe("7D1", "22F190", byteArrayOf(0x7F, 0x22, 0x31))
        )
    }

    @Test
    fun countAnsweredModules_countsModulesNotDidsOrLines() {
        val lines = listOf(
            "Модуль 7A0: ответ 22F187 (5B): 62 F1 87 00 01",
            "Модуль 7A0: ответ 22F190 (5B): 62 F1 90 00 02",
            "Модуль 7A4: нет ответа (22F187/22F190)",
            "Модуль 7D1: NRC 0x31 на 22F190 (присутствует, DID закрыт)"
        )
        assertEquals(2, EcuScoutEngine.countAnsweredModules(lines))
        assertEquals(0, EcuScoutEngine.countAnsweredModules(listOf("Модуль 7A4: нет ответа (22F187/22F190)")))
    }

    @Test
    fun clusterSweepDids_coversIdentificationBlockF100ToF1FF() {
        val dids = EcuScoutEngine.clusterSweepDids()
        assertEquals(256, dids.size)
        assertEquals("22F100", dids.first())
        assertEquals("22F1FF", dids.last())
        assertTrue(dids.all { Regex("22F1[0-9A-F]{2}").matches(it) })
    }

    @Test
    fun describeClusterSweepAnswer_logsOnlyPositiveEchoOfRequestedDid() {
        val positive = byteArrayOf(0x62, 0xF1.toByte(), 0xA0.toByte(), 0x00, 0x04, 0x08, 0x1C)
        assertEquals(
            "7C6 22F1A0 (7B): 62 F1 A0 00 04 08 1C",
            EcuScoutEngine.describeClusterSweepAnswer("7C6", "22F1A0", positive)
        )
        assertEquals(
            "7C6 22F1A0 (7B): 62 F1 A0 00 04 08 1C",
            EcuScoutEngine.describeClusterSweepAnswer("7C6", "22F1A0", positive, "7CE")
        )
        assertEquals(
            "7C6 22F1A0 (7B): 62 F1 A0 00 04 08 1C с 7CF",
            EcuScoutEngine.describeClusterSweepAnswer("7C6", "22F1A0", positive, "7CF")
        )
        assertEquals(
            null,
            EcuScoutEngine.describeClusterSweepAnswer("7C6", "22F1A0", byteArrayOf(0x7F, 0x22, 0x31))
        )
        assertEquals(
            null,
            EcuScoutEngine.describeClusterSweepAnswer("7C6", "22F1A0", byteArrayOf(0x62, 0xF1.toByte(), 0xA1.toByte(), 0x01))
        )
    }

    @Test
    fun elm327Client_enforcesReadOnlyPolicyAndCleansResponses() {
        val dummyProvider: () -> UsbCh340Transport = {
            throw IllegalStateException("Transport should not be invoked in unit test")
        }
        val client = Elm327Client(dummyProvider)

        assertTrue(client.isCommandAllowed("0105"))
        assertTrue(client.isCommandAllowed("0902"))
        assertTrue(client.isCommandAllowed("2102"))
        assertTrue(client.isCommandAllowed("22F190"))
        assertTrue(client.isCommandAllowed("ATZ"))
        assertTrue(client.isCommandAllowed("ATSH 7E1"))
        assertTrue(client.isCommandAllowed("ATST 32"))
        assertTrue(client.isCommandAllowed("ATST 64"))
        assertTrue(client.isCommandAllowed("ATRV"))
        assertTrue(client.isCommandAllowed("03"))
        assertTrue(client.isCommandAllowed("07"))
        assertTrue(client.isCommandAllowed("0A"))
        assertFalse(client.isCommandAllowed("0A00"))
        assertTrue(client.isCommandAllowed("0600"))
        assertTrue(client.isCommandAllowed("060B21"))

        assertFalse(client.isCommandAllowed("04"))
        assertFalse(client.isCommandAllowed("0400"))
        assertFalse(client.isCommandAllowed("1101"))
        assertFalse(client.isCommandAllowed("2E010100"))
        assertFalse(client.isCommandAllowed("2F010103"))
        assertFalse(client.isCommandAllowed("3101FF00"))

        val cleaned = client.cleanResponse(
            raw = "2102\rSEARCHING...\r7E9 04 61 02 00 07\r\r>",
            sentCommand = "2102"
        )
        assertEquals("7E9 04 61 02 00 07", cleaned)
    }

    @Test
    fun elm327Client_initResponseValidationRejectsErrors() {
        val client = Elm327Client {
            throw IllegalStateException("Transport should not be invoked in unit test")
        }
        assertTrue(client.isInitResponseOk("OK"))
        assertTrue(client.isInitResponseOk("ok\r"))
        assertFalse(client.isInitResponseOk(""))
        assertFalse(client.isInitResponseOk("?"))
        assertFalse(client.isInitResponseOk("ERROR"))
        assertFalse(client.isInitResponseOk("UNABLE TO CONNECT"))
        assertFalse(client.isInitResponseOk("STOPPED"))
        assertFalse(client.isInitResponseOk("BUS INIT: ...ERROR"))
        assertFalse(client.isInitResponseOk("garbled###"))
        assertFalse(client.isInitResponseOk("ELM327 v1.5"))
    }

    @Test
    fun mode06CanRequestsAreTwoBytesAndPagesStopAtE0() {
        assertEquals("0600", EcuScoutEngine.mode06Command(0x00))
        assertEquals("060B", EcuScoutEngine.mode06Command(0x0B))
        assertEquals("06A1", EcuScoutEngine.mode06Command(0xA1))
        assertEquals(4, EcuScoutEngine.mode06Command(0xC3).length)

        assertEquals(0x20, EcuScoutEngine.nextMode06MidPage(0x00))
        assertEquals(0xE0, EcuScoutEngine.nextMode06MidPage(0xC0))
        assertEquals(null, EcuScoutEngine.nextMode06MidPage(0xE0))
    }

    @Test
    fun decodeCvvtOilTemp_appliesPluginFormulaOn2101Byte36() {
        val frame = ByteArray(37)
        frame[0] = 0x61
        frame[1] = 0x01
        frame[36] = 0xF0.toByte()
        assertEquals(132.0, EcuScoutEngine.decodeCvvtOilTemp(frame)!!, 0.001)

        frame[36] = 0xBF.toByte()
        assertEquals(95.25, EcuScoutEngine.decodeCvvtOilTemp(frame)!!, 0.001)

        assertEquals(null, EcuScoutEngine.decodeCvvtOilTemp(frame.copyOf(36)))
        val wrongPid = frame.copyOf().also { it[1] = 0x04 }
        assertEquals(null, EcuScoutEngine.decodeCvvtOilTemp(wrongPid))
        assertEquals(null, EcuScoutEngine.decodeCvvtOilTemp(null))
    }

    @Test
    fun decodeEcmFlags_readsWotFuelCutAndKnockBitsFrom2104() {
        val frame = ByteArray(24)
        frame[0] = 0x61
        frame[1] = 0x04
        frame[10] = 0x08
        frame[11] = 0x01
        frame[23] = 0x01
        val flags = EcuScoutEngine.decodeEcmFlags(frame)!!
        assertTrue(flags.wot)
        assertTrue(flags.fuelCut)
        assertTrue(flags.knock)

        val calm = ByteArray(24).also {
            it[0] = 0x61
            it[1] = 0x04
        }
        val noFlags = EcuScoutEngine.decodeEcmFlags(calm)!!
        assertFalse(noFlags.wot)
        assertFalse(noFlags.fuelCut)
        assertFalse(noFlags.knock)

        assertEquals(null, EcuScoutEngine.decodeEcmFlags(calm.copyOf(23)))
        val wrongPid = calm.copyOf().also { it[1] = 0x01 }
        assertEquals(null, EcuScoutEngine.decodeEcmFlags(wrongPid))
        assertEquals(null, EcuScoutEngine.decodeEcmFlags(null))
    }

    @Test
    fun decodeKnockRetard_readsFourCylindersFrom2119() {
        val frame = ByteArray(27)
        frame[0] = 0x61
        frame[1] = 0x19
        frame[23] = 0xFF.toByte()
        frame[24] = 0xBF.toByte()
        frame[25] = 0xFF.toByte()
        frame[26] = 0xBF.toByte()

        assertEquals(
            listOf(0.0, -48.0, 0.0, -48.0),
            EcuScoutEngine.decodeKnockRetard(frame)
        )
        assertEquals(null, EcuScoutEngine.decodeKnockRetard(frame.copyOf(26)))
        val wrongPid = frame.copyOf().also { it[1] = 0x04 }
        assertEquals(null, EcuScoutEngine.decodeKnockRetard(wrongPid))
        assertEquals(null, EcuScoutEngine.decodeKnockRetard(null))
    }

    @Test
    fun decodeTcuShaftSpeeds_readOutputAndSlipFrom21A0() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        frame[13] = 0x06
        frame[14] = 0x40
        frame[18] = 0x08
        frame[19] = 0x00

        assertEquals(400.0, EcuScoutEngine.decodeTcuOutputRpm(frame)!!, 0.001)
        assertEquals(0.0, EcuScoutEngine.decodeTcuSlipRpm(frame)!!, 0.001)

        frame[19] = 0x40
        assertEquals(16.0, EcuScoutEngine.decodeTcuSlipRpm(frame)!!, 0.001)

        frame[18] = 0x0A
        frame[19] = 0x80.toByte()
        assertEquals(
            (10 * 256 + 128) * 0.25 - 512.0,
            EcuScoutEngine.decodeTcuSlipRpm(frame)!!,
            0.001
        )

        assertEquals(null, EcuScoutEngine.decodeTcuOutputRpm(frame.copyOf(14)))
        assertEquals(null, EcuScoutEngine.decodeTcuSlipRpm(frame.copyOf(19)))
        assertEquals(null, EcuScoutEngine.decodeTcuOutputRpm(null))
        assertEquals(null, EcuScoutEngine.decodeTcuSlipRpm(null))
    }

    @Test
    fun decodeTccLock_readsBit0x10OfByte24() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        frame[24] = 0x13
        assertEquals(true, EcuScoutEngine.decodeTccLock(frame))

        frame[24] = 0x03
        assertEquals(false, EcuScoutEngine.decodeTccLock(frame))

        frame[24] = 0x00
        assertEquals(false, EcuScoutEngine.decodeTccLock(frame))

        assertEquals(null, EcuScoutEngine.decodeTccLock(frame.copyOf(24)))
        assertEquals(null, EcuScoutEngine.decodeTccLock(null))
    }

    @Test
    fun decodeTcuTurbineRpm_readsBytes11And12Of21A0() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        frame[11] = 0x07
        frame[12] = 0xD0.toByte()
        assertEquals(500.0, EcuScoutEngine.decodeTcuTurbineRpm(frame)!!, 0.001)

        frame[11] = 0x0A
        frame[12] = 0x80.toByte()
        assertEquals((10 * 256 + 128) * 0.25, EcuScoutEngine.decodeTcuTurbineRpm(frame)!!, 0.001)

        assertEquals(null, EcuScoutEngine.decodeTcuTurbineRpm(frame.copyOf(12)))
        assertEquals(null, EcuScoutEngine.decodeTcuTurbineRpm(null))
    }

    @Test
    fun decodeDt1_readsMaskedBitsFrom21A1Byte6() {
        val frame = ByteArray(20)
        frame[0] = 0x61
        frame[1] = 0xA1.toByte()
        frame[6] = 0x05
        assertEquals(5, EcuScoutEngine.decodeDt1(frame))

        frame[6] = 0xFA.toByte()
        assertEquals(2, EcuScoutEngine.decodeDt1(frame))

        frame[1] = 0xA0.toByte()
        assertEquals(null, EcuScoutEngine.decodeDt1(frame))

        assertEquals(null, EcuScoutEngine.decodeDt1(frame.copyOf(6)))
        assertEquals(null, EcuScoutEngine.decodeDt1(null))
    }

    @Test
    fun decodeIpwMs_readsByte24Of2102() {
        val frame = ByteArray(25)
        frame[0] = 0x61
        frame[1] = 0x02
        frame[24] = 0x64
        assertEquals(81.92, EcuScoutEngine.decodeIpwMs(frame)!!, 0.001)

        frame[24] = 0x00
        assertEquals(0.0, EcuScoutEngine.decodeIpwMs(frame)!!, 0.001)

        assertEquals(null, EcuScoutEngine.decodeIpwMs(frame.copyOf(24)))
        val wrongPid = frame.copyOf().also { it[1] = 0x04 }
        assertEquals(null, EcuScoutEngine.decodeIpwMs(wrongPid))
        assertEquals(null, EcuScoutEngine.decodeIpwMs(null))
    }

    @Test
    fun decodeEcmFlags_invertedMasksStayFalse() {
        val frame = ByteArray(24)
        frame[0] = 0x61
        frame[1] = 0x04
        frame[10] = 0xF7.toByte()
        frame[11] = 0xFE.toByte()
        frame[23] = 0xFE.toByte()
        val flags = EcuScoutEngine.decodeEcmFlags(frame)!!
        assertFalse(flags.wot)
        assertFalse(flags.fuelCut)
        assertFalse(flags.knock)
    }

    @Test
    fun decodeTccLock_ignoresBits0x20To0x80() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        for (bit in intArrayOf(0x20, 0x40, 0x80)) {
            frame[24] = bit.toByte()
            assertEquals(false, EcuScoutEngine.decodeTccLock(frame))
        }
        frame[24] = 0x90.toByte()
        assertEquals(true, EcuScoutEngine.decodeTccLock(frame))
    }

    @Test
    fun decodeTcuOutputRpm_handlesHighByteUnsigned() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        frame[13] = 0x80.toByte()
        frame[14] = 0x00
        assertEquals(8192.0, EcuScoutEngine.decodeTcuOutputRpm(frame)!!, 0.001)
    }

    @Test
    fun decodeTcuSlipRpm_supportsNegativeSlip() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA0.toByte()
        assertEquals(-512.0, EcuScoutEngine.decodeTcuSlipRpm(frame)!!, 0.001)

        frame[18] = 0x01
        assertEquals(-448.0, EcuScoutEngine.decodeTcuSlipRpm(frame)!!, 0.001)
    }

    @Test
    fun decodeTcuFamily_rejectsWrongPid() {
        val frame = ByteArray(30)
        frame[0] = 0x61
        frame[1] = 0xA1.toByte()
        assertEquals(null, EcuScoutEngine.decodeTcuTurbineRpm(frame))
        assertEquals(null, EcuScoutEngine.decodeTcuOutputRpm(frame))
        assertEquals(null, EcuScoutEngine.decodeTcuSlipRpm(frame))
        assertEquals(null, EcuScoutEngine.decodeTccLock(frame))
    }

    @Test
    fun decodeDtcResponse_parsesMode0APermanentCodes() {
        val perm = byteArrayOf(0x4A, 0x01, 0x03, 0x04)
        assertEquals(listOf("P0304"), EcuScoutEngine.decodeDtcResponse(perm))

        val emptyPerm = byteArrayOf(0x4A, 0x00, 0x00, 0x00)
        assertEquals(emptyList<String>(), EcuScoutEngine.decodeDtcResponse(emptyPerm))

        val nrc = byteArrayOf(0x7F, 0x0A, 0x11)
        assertEquals(emptyList<String>(), EcuScoutEngine.decodeDtcResponse(nrc))
    }

    @Test
    fun decodeExtraMode01Pids_applyStandardSaeJ1979Formulas() {
        assertEquals(
            "MIL=ON, DTC=2, B=0x07 C=0x65 D=0x04",
            EcuScoutEngine.decodeMode01MilStatus(
                byteArrayOf(0x41, 0x01, 0x82.toByte(), 0x07, 0x65, 0x04)
            )
        )
        assertEquals(
            "A=0x00 B=0x07 C=0x65 D=0x00",
            EcuScoutEngine.decodeMode01DriveCycleStatus(
                byteArrayOf(0x41, 0x41, 0x00, 0x07, 0x65, 0x00)
            )
        )
        assertEquals(2, EcuScoutEngine.decodeMode01FuelSystemStatus(byteArrayOf(0x41, 0x03, 0x02, 0x00)))
        assertEquals("OL-load/DFCO(4)", EcuScoutEngine.formatFuelSystemStatus(4))

        val o2Payload = byteArrayOf(0x41, 0x14, 0x90.toByte(), 0x80.toByte())
        assertEquals(0.720, EcuScoutEngine.decodeMode01O2Voltage(o2Payload)!!, 0.0005)
        assertEquals(0.0, EcuScoutEngine.decodeMode01O2Trim(o2Payload)!!, 0.001)
        assertEquals(null, EcuScoutEngine.decodeMode01O2Trim(byteArrayOf(0x41, 0x14, 0x50, 0xFF.toByte())))

        assertEquals(612.3, EcuScoutEngine.decodeMode01CatTemp(byteArrayOf(0x41, 0x3C, 0x19, 0x7B))!!, 0.05)
        assertEquals(22, EcuScoutEngine.decodeMode01AmbientTemp(byteArrayOf(0x41, 0x46, 0x3E)))
        assertEquals(101, EcuScoutEngine.decodeMode01U8(byteArrayOf(0x41, 0x33, 0x65), 0x33))
        assertEquals(1000, EcuScoutEngine.decodeMode01U16(byteArrayOf(0x41, 0x31, 0x03, 0xE8.toByte()), 0x31))
        assertEquals(100.0, EcuScoutEngine.decodeMode01AbsLoad(byteArrayOf(0x41, 0x43, 0x00, 0xFF.toByte()))!!, 0.01)
        assertEquals(1.0, EcuScoutEngine.decodeMode01EquivRatio(byteArrayOf(0x41, 0x44, 0x80.toByte(), 0x00))!!, 0.0005)

        val secTrim = EcuScoutEngine.decodeMode01SecondaryTrim(byteArrayOf(0x41, 0x55, 0x80.toByte(), 0xFF.toByte()), 0x55)!!
        assertEquals(0.0, secTrim.first, 0.001)
        assertEquals(null, secTrim.second)

        val secTrimTwoBanks = EcuScoutEngine.decodeMode01SecondaryTrim(byteArrayOf(0x41, 0x56, 0x90.toByte(), 0x70), 0x56)!!
        assertEquals(12.5, secTrimTwoBanks.first, 0.001)
        assertEquals(-12.5, secTrimTwoBanks.second!!, 0.001)

        // Wrong PID and short payload guards
        assertEquals(null, EcuScoutEngine.decodeMode01CatTemp(byteArrayOf(0x41, 0x3D, 0x19, 0x7B)))
        assertEquals(null, EcuScoutEngine.decodeMode01CatTemp(byteArrayOf(0x41, 0x3C, 0x19)))
        assertEquals(null, EcuScoutEngine.decodeMode01EquivRatio(byteArrayOf(0x41, 0x44, 0x80.toByte())))
        assertEquals(null, EcuScoutEngine.decodeMode01MilStatus(byteArrayOf(0x41, 0x01, 0x00, 0x00, 0x00)))
    }

    @Test
    fun extraMode01Snapshot_coversAll22PidsAndFormatsSummaries() {
        assertEquals(22, EcuScoutEngine.EXTRA_MODE01_PIDS.size)
        assertEquals(22, EcuScoutEngine.EXTRA_MODE01_PIDS.map { it.first }.distinct().size)

        assertEquals(
            "612.3 °C",
            EcuScoutEngine.decodeExtraMode01Summary("013C", byteArrayOf(0x41, 0x3C, 0x19, 0x7B))
        )
        assertEquals(
            "B1=CL(2), B2=OFF(0)",
            EcuScoutEngine.decodeExtraMode01Summary("0103", byteArrayOf(0x41, 0x03, 0x02, 0x00))
        )
        assertEquals(
            "0.720 В, STFT=N/A (0xFF)",
            EcuScoutEngine.decodeExtraMode01Summary("0114", byteArrayOf(0x41, 0x14, 0x90.toByte(), 0xFF.toByte()))
        )
        assertEquals(
            "λ=1.000",
            EcuScoutEngine.decodeExtraMode01Summary("0144", byteArrayOf(0x41, 0x44, 0x80.toByte(), 0x00))
        )
        assertEquals(
            "250 км",
            EcuScoutEngine.decodeExtraMode01Summary("0121", byteArrayOf(0x41, 0x21, 0x00, 0xFA.toByte()))
        )
        assertEquals(
            "45 мин",
            EcuScoutEngine.decodeExtraMode01Summary("014E", byteArrayOf(0x41, 0x4E, 0x00, 0x2D))
        )
        assertEquals(
            "сырое 22 °C (не ambient)",
            EcuScoutEngine.decodeExtraMode01Summary("0146", byteArrayOf(0x41, 0x46, 0x3E))
        )
    }

    @Test
    fun decodeExtraMode01Summary_formats0114WithNumericStft() {
        assertEquals(
            "0.510 В, STFT=0.0 %",
            EcuScoutEngine.decodeExtraMode01Summary("0114", byteArrayOf(0x41, 0x14, 0x66, 0x80.toByte()))
        )
    }

    @Test
    fun decodeExtraMode01Summary_formats0114WithUnusedStft() {
        assertEquals(
            "0.510 В, STFT=N/A (0xFF)",
            EcuScoutEngine.decodeExtraMode01Summary("0114", byteArrayOf(0x41, 0x14, 0x66, 0xFF.toByte()))
        )
    }

    @Test
    fun decodeExtraMode01Summary_formats0155WithTwoBanks() {
        assertEquals(
            "B1=12.5 %, B2=-12.5 %",
            EcuScoutEngine.decodeExtraMode01Summary("0155", byteArrayOf(0x41, 0x55, 0x90.toByte(), 0x70))
        )
    }

    @Test
    fun decodeExtraMode01Summary_formats0155WithSingleBank() {
        assertEquals(
            "B1=12.5 %",
            EcuScoutEngine.decodeExtraMode01Summary("0155", byteArrayOf(0x41, 0x55, 0x90.toByte(), 0xFF.toByte()))
        )
    }

    @Test
    fun decodeExtraMode01Summary_formats0156WithTwoBanks() {
        assertEquals(
            "B1=12.5 %, B2=-12.5 %",
            EcuScoutEngine.decodeExtraMode01Summary("0156", byteArrayOf(0x41, 0x56, 0x90.toByte(), 0x70))
        )
    }

    @Test
    fun tripMode01Pids_includesFiveDynamicExtraPidsWhenSupported() {
        val supported = listOf("0103", "0114", "013C", "0144", "0149", "010C")
        val plan = EcuScoutEngine.tripMode01Pids(supported)
        assertEquals(listOf("010C", "0103", "0114", "013C", "0144", "0149"), plan)
    }
}
