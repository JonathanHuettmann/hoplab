// SPDX-License-Identifier: GPL-3.0-or-later

package parts

// Driver is a sensor the program of the sensor board can read, see firmware/sensor-board/sensors.cpp.
type Driver struct {
	Addresses []int    // on the I2C bus, as delivered first
	Also      int      // address of a second chip on the same board
	Pins      []string // of the QT Py RP2040, for sensors that are not on the bus
}

var Drivers = map[string]Driver{
	"adxl343":  {Addresses: []int{0x53, 0x1D}},
	"adxl375":  {Addresses: []int{0x53, 0x1D}},
	"aht20":    {Addresses: []int{0x38}},
	"amg8833":  {Addresses: []int{0x69, 0x68}},
	"as7341":   {Addresses: []int{0x39}},
	"bh1750":   {Addresses: []int{0x23, 0x5C}},
	"bme280":   {Addresses: []int{0x77, 0x76}},
	"bme680":   {Addresses: []int{0x77, 0x76}},
	"bmp3xx":   {Addresses: []int{0x77, 0x76}},
	"bmp5xx":   {Addresses: []int{0x47, 0x46}},
	"bno055":   {Addresses: []int{0x28, 0x29}},
	"bno085":   {Addresses: []int{0x4A, 0x4B}},
	"dps310":   {Addresses: []int{0x77, 0x76}},
	"ens160":   {Addresses: []int{0x53, 0x52}},
	"h3lis331": {Addresses: []int{0x18, 0x19}},
	"hx711":    {Pins: []string{"A2", "A3"}},
	"icm20948": {Addresses: []int{0x69, 0x68}},
	"ina260":   {Addresses: []int{0x40, 0x41, 0x44, 0x45}},
	"lis3dh":   {Addresses: []int{0x18, 0x19}},
	"lis3mdl":  {Addresses: []int{0x1C, 0x1E}},
	"lsm6dsox": {Addresses: []int{0x6A, 0x6B}, Also: 0x1C},
	"ltr390":   {Addresses: []int{0x53}},
	"max31855": {Pins: []string{"SDA"}},
	"max31865": {Pins: []string{"SCL"}},
	"mcp9808":  {Addresses: []int{0x18, 0x19, 0x1A, 0x1B}},
	"mlx90393": {Addresses: []int{0x0C, 0x18, 0x0D, 0x19}},
	"mlx90640": {Addresses: []int{0x33}},
	"mmc5603":  {Addresses: []int{0x30}},
	"mpu6050":  {Addresses: []int{0x68, 0x69}},
	"ms8607":   {Addresses: []int{0x40}, Also: 0x76},
	"nau7802":  {Addresses: []int{0x2A}},
	"pa1010d":  {Addresses: []int{0x10}},
	"pa1616d":  {Pins: []string{"A0", "A1"}},
	"pmsa003i": {Addresses: []int{0x12}},
	"scd30":    {Addresses: []int{0x61}},
	"scd4x":    {Addresses: []int{0x62}},
	"sgp40":    {Addresses: []int{0x59}},
	"sgp41":    {Addresses: []int{0x59}},
	"sht4x":    {Addresses: []int{0x44, 0x45, 0x46}},
	"sph0645":  {Pins: []string{"SDA", "SCL"}},
	"tmp117":   {Addresses: []int{0x48, 0x49, 0x4A, 0x4B}},
	"tsl2591":  {Addresses: []int{0x29}},
	"veml7700": {Addresses: []int{0x10}},
	"vl53l0x":  {Addresses: []int{0x29}},
	"vl53l4cx": {Addresses: []int{0x29}},
}

// Clash finds sensors that cannot work together on one sensor board: pairs of indices into the list of drivers.
// jumper lists those that need another address than the one they are delivered with.
func Clash(list []string) (pairs [][2]int, jumper map[int]int) {
	jumper = map[int]int{}
	address, pin := map[int]int{}, map[string]int{}
	for i, id := range list { // second chips cannot move
		if a := Drivers[id].Also; a != 0 {
			address[a] = i
		}
	}
	// Every sensor takes the first free address, or pushes an earlier one to another address.
	var place func(i int, seen map[int]bool) bool
	place = func(i int, seen map[int]bool) bool {
		for _, a := range Drivers[list[i]].Addresses {
			if _, used := address[a]; !used {
				address[a] = i
				return true
			}
		}
		for _, a := range Drivers[list[i]].Addresses {
			o := address[a]
			if seen[a] || Drivers[list[o]].Also == a {
				continue
			}
			seen[a] = true
			if place(o, seen) {
				address[a] = i
				return true
			}
		}
		return false
	}
	for i, id := range list {
		d := Drivers[id]
		if len(d.Addresses) > 0 && !place(i, map[int]bool{}) {
			for _, a := range d.Addresses {
				if o, used := address[a]; used && o != i {
					pairs = append(pairs, [2]int{o, i})
					break
				}
			}
		}
		for _, p := range d.Pins {
			if o, used := pin[p]; used {
				pairs = append(pairs, [2]int{o, i})
				break
			}
			pin[p] = i
		}
	}
	for a, i := range address {
		if d := Drivers[list[i]]; a != d.Also && a != d.Addresses[0] {
			jumper[i] = a
		}
	}
	return pairs, jumper
}
