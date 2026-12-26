// SPDX-License-Identifier: GPL-3.0-or-later

package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/JonathanHuettmann/hoplab/internal/server"
	"github.com/JonathanHuettmann/hoplab/internal/wiring"
	"github.com/JonathanHuettmann/hoplab/rockets"
)

const blueprintUse = `hoplab blueprint guide              reference with every step, value and output, for people and agents
hoplab blueprint check FILE.xml     read a blueprint and report every mistake
hoplab blueprint fly FILE.xml       fly it once in the simulator and print what every step did
hoplab blueprint schema             XML schema for editors
hoplab blueprint export PROJECT     write the wiring of a project file as a blueprint

FILE - reads from standard input. Options:`

// blueprint is the way for agents to write and test the wiring without the page.
func blueprint(ctx context.Context, args []string) int {
	fs := flag.NewFlagSet("hoplab blueprint", flag.ContinueOnError)
	ready := fs.String("rocket", "first-hop", "ready-made rocket to use, see rockets/")
	file := fs.String("project", "", "project file to use instead, saved in HopLab under Projects")
	fault := fs.String("fault", "", "fly with a failure, for example no-ignition or gps-loss")
	asJSON := fs.Bool("json", false, "print the flight as JSON")
	fs.Usage = func() { fmt.Fprintln(fs.Output(), blueprintUse); fs.PrintDefaults() }
	if len(args) == 0 {
		fs.Usage()
		return 2
	}
	what, rest := args[0], []string{}
	for a := args[1:]; ; { // options may come before or after the file
		if err := fs.Parse(a); err != nil {
			return 2
		}
		if fs.NArg() == 0 {
			break
		}
		rest, a = append(rest, fs.Arg(0)), fs.Args()[1:]
	}
	fail := func(err error) int { fmt.Fprintln(os.Stderr, "hoplab blueprint:", err); return 1 }
	open := func(name string) ([]byte, error) {
		if name == "-" {
			return io.ReadAll(io.LimitReader(os.Stdin, 2<<20))
		}
		return os.ReadFile(name)
	}
	var p server.Project
	var err error
	if what == "export" && len(rest) == 1 {
		*file = rest[0]
	}
	if *file != "" {
		var data []byte
		if data, err = open(*file); err == nil {
			p, err = server.ReadProject(data)
		}
	} else {
		all, e := rockets.All()
		names := []string{}
		err = e
		for _, r := range all {
			if names = append(names, r.ID); r.ID == *ready {
				p, err = server.ReadProject(r.Project)
			}
		}
		if err == nil && p.Rocket.Motor == "" && p.Rocket.Engine == "" {
			err = fmt.Errorf("no ready-made rocket %q, there are: %s", *ready, strings.Join(names, ", "))
		}
	}
	if err != nil {
		return fail(err)
	}
	switch {
	case what == "guide":
		fmt.Print(p.Guide())
		return 0
	case what == "schema":
		os.Stdout.Write(wiring.Schema())
		return 0
	case what == "export" && len(rest) == 1:
		os.Stdout.Write(p.Export())
		return 0
	case (what != "check" && what != "fly") || len(rest) != 1:
		fs.Usage()
		return 2
	}
	data, err := open(rest[0])
	if err != nil {
		return fail(err)
	}
	before := len(p.Payload)
	if bad := p.Import(data, false); len(bad) > 0 {
		for _, b := range bad {
			fmt.Printf("error    %s\n", b.Error())
		}
		return 1
	}
	for _, m := range p.Payload[before:] {
		fmt.Printf("info     adds the module %s to the payload bay\n", m.Module)
	}
	errors := 0
	for _, i := range p.Check() {
		if i.Level == "error" {
			errors++
		}
		where := ""
		if i.Node != "" {
			where = map[bool]string{false: "step ", true: "route "}[strings.Contains(i.Node, ">")] + i.Node + ": "
		}
		fmt.Printf("%-8s %s%s\n", i.Level, where, i.Text.EN)
	}
	if errors > 0 {
		return 1
	}
	if what == "check" {
		fmt.Printf("ok       %d steps, %d routes\n", len(p.Wiring.Nodes), len(p.Wiring.Edges))
		return 0
	}
	t, err := p.Try(ctx, *fault)
	if err != nil && t.Result.Outcome == "" {
		return fail(err)
	}
	if *asJSON {
		json.NewEncoder(os.Stdout).Encode(t)
	} else {
		runs := map[string]int{}
		fmt.Println("   time   height  step")
		for _, r := range t.Ran {
			switch {
			case r.Step != "":
				runs[r.Step]++
				if runs[r.Step] == 21 {
					fmt.Printf("%28s ... runs more often, the number is below\n", r.Step)
				}
				if runs[r.Step] <= 20 {
					fmt.Printf("%6.1f s %6.1f m  %-12s %s\n", r.Time, r.Height, r.Step, r.Value)
				}
			case !r.Passed && runs[r.Step] <= 20:
				if runs[r.From+">"+r.To]++; runs[r.From+">"+r.To] <= 5 {
					met := ""
					for _, x := range r.Seen {
						met += ", " + x.ID + " = " + x.Value
					}
					fmt.Printf("%6.1f s %6.1f m  %-12s filter to %s not true%s\n", r.Time, r.Height, r.From, r.To, met)
				}
			}
		}
		fmt.Println("\nruns  step")
		for _, n := range p.Wiring.Nodes {
			fmt.Printf("%4d  %s (%s)\n", runs[n.ID], n.ID, n.Type)
		}
		fmt.Printf("\nflight: %s, top %.1f m, %.1f s\n", t.Result.Outcome, t.Result.Apogee, t.Result.Time)
	}
	if err != nil {
		return fail(err)
	}
	return 0
}
